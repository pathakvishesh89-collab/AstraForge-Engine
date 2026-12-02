// AstraForge native — Direct3D 11 backend.
//
// Renders offscreen (no swapchain, no window) so the same code path runs in the
// interactive shell, the CLI, and headless CI through the WARP software device.
#include "astra/gpu.hpp"

#include <cstring>

#if defined(_WIN32) && defined(ASTRA_HAS_D3D11)

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX  // windows.h defines min/max macros that break std::min/std::max
#endif
#include <windows.h>

#include <d3d11.h>
#include <d3dcompiler.h>
#include <dxgi.h>
#include <wrl/client.h>

#include <algorithm>
#include <cmath>
#include <functional>
#include <iterator>
#include <vector>

using Microsoft::WRL::ComPtr;

namespace astra {
namespace {

const char* kShaderSource = R"HLSL(
cbuffer Frame : register(b0) {
  float4x4 viewProj;
  float4x4 lightViewProj;
  float4 lightDirIntensity;
  float4 lightColor;
  float4 cameraPos;
  float4 skyZenith;
  float4 skyHorizon;
  float4 skyGround;
  float4 skySunGlow;
  float4 fogColorDensity;
  float4 cameraRightTan;
  float4 cameraUpTan;
  float4 cameraForward;
  float4 screenSize;
};

cbuffer Object : register(b1) {
  float4x4 world;
  float4 albedoMetallic;
  float4 pbrFlags;   // x roughness, y emissive strength, z has texture, w checker scale
  float4 emissive;
};

Texture2D baseTexture : register(t0);
SamplerState baseSampler : register(s0);
Texture2D<float> shadowTexture : register(t1);
SamplerComparisonState shadowSampler : register(s1);

struct VSIn {
  float3 position : POSITION;
  float3 normal : NORMAL;
  float2 uv : TEXCOORD0;
};

struct VSOut {
  float4 position : SV_POSITION;
  float3 world : TEXCOORD0;
  float3 normal : TEXCOORD1;
  float2 uv : TEXCOORD2;
  float4 lightPos : TEXCOORD3;
};

VSOut VSMain(VSIn input) {
  VSOut output;
  float4 worldPos = mul(world, float4(input.position, 1.0));
  output.world = worldPos.xyz;
  output.normal = mul((float3x3)world, input.normal);
  output.uv = input.uv;
  output.position = mul(viewProj, worldPos);
  output.lightPos = mul(lightViewProj, worldPos);
  return output;
}

float4 VSShadow(VSIn input) : SV_Position {
  float4 worldPos = mul(world, float4(input.position, 1.0));
  return mul(lightViewProj, worldPos);
}

float3 SkyColor(float3 dir) {
  const float3 toSun = lightDirIntensity.xyz;
  float up = pow(saturate(dir.y), 0.42);
  float3 col = lerp(skyHorizon.rgb, skyZenith.rgb, up);
  float below = 1.0 - saturate((dir.y + 0.18) / 0.20);
  col = lerp(col, skyGround.rgb, below);
  float sunDot = saturate(dot(dir, toSun));
  float disk = pow(sunDot, 2000.0) * 9.0;
  float glow = pow(sunDot, 64.0) * 0.45 + pow(sunDot, 8.0) * 0.10;
  col += skySunGlow.rgb * (disk + glow) * skySunGlow.w;
  return col;
}

float3 Lighting(VSOut input) {
  float3 n = normalize(input.normal);
  float3 view = normalize(cameraPos.xyz - input.world);
  if (dot(n, view) < 0.0) n = -n;

  float3 albedo = albedoMetallic.rgb;
  if (pbrFlags.z > 0.5) {
    float3 texel = baseTexture.Sample(baseSampler, input.uv).rgb;
    albedo = albedo * texel;
  }
  if (pbrFlags.w > 0.0) {
    float2 cell = floor(input.world.xz * pbrFlags.w);
    float odd = fmod(abs(cell.x) + abs(cell.y), 2.0);
    albedo *= odd > 0.5 ? 1.9 : 0.55;
  }

  const float3 lightDir = lightDirIntensity.xyz;
  const float intensity = lightDirIntensity.w;
  const float metallic = albedoMetallic.w;
  const float roughness = clamp(pbrFlags.x, 0.04, 1.0);

  float visibility = 1.0;
  float3 lightPos = input.lightPos.xyz / max(input.lightPos.w, 1e-5);
  float2 suv = float2(lightPos.x * 0.5 + 0.5, 0.5 - lightPos.y * 0.5);
  if (lightColor.w > 0.0 && all(suv > 0.002) && all(suv < 0.998) && lightPos.z > 0.0 && lightPos.z < 1.0) {
    float bias = 0.0016 + 0.0025 * (1.0 - saturate(dot(n, lightDir)));
    float z = lightPos.z - bias;
    float texel = 1.0 / max(lightColor.w, 1.0);
    float lit = 0.0;
    [unroll] for (int dy = -1; dy <= 1; dy++) {
      [unroll] for (int dx = -1; dx <= 1; dx++) {
        lit += shadowTexture.SampleCmpLevelZero(shadowSampler, suv + float2(dx, dy) * texel, z);
      }
    }
    visibility = 0.25 + 0.75 * (lit / 9.0);
  }

  float nDotL = saturate(dot(n, lightDir));
  float3 halfVector = normalize(lightDir + view);
  float nDotH = saturate(dot(n, halfVector));
  float nDotV = max(dot(n, view), 0.001);
  float alpha = roughness * roughness;
  float alpha2 = alpha * alpha;
  float denom = nDotH * nDotH * (alpha2 - 1.0) + 1.0;
  float distribution = alpha2 / (3.14159265 * denom * denom);
  float k = alpha * 0.5;
  float geo = (nDotL / (nDotL * (1.0 - k) + k)) * (nDotV / (nDotV * (1.0 - k) + k));
  float3 f0 = lerp(float3(0.04, 0.04, 0.04), albedo, metallic);
  float3 fresnel = f0 + (1.0 - f0) * pow(1.0 - saturate(dot(halfVector, view)), 5.0);
  float3 specular = fresnel * (distribution * geo * 0.25 / max(nDotL * nDotV, 0.001));
  float3 diffuse = albedo * ((1.0 - metallic) / 3.14159265);

  float3 color = (diffuse + specular) * lightColor.rgb * (intensity * nDotL * visibility);

  float3 ambientSkyColor = skyZenith.rgb * 0.9 + skySunGlow.rgb * 0.18;
  float3 ambientGroundColor = skyGround.rgb * 1.1;
  float3 ambient = lerp(ambientGroundColor, ambientSkyColor, n.y * 0.5 + 0.5);
  color += ambient * albedo * (0.55 * (1.0 - metallic * 0.7));

  float3 incident = normalize(input.world - cameraPos.xyz);
  float3 reflectionDir = incident - n * (2.0 * dot(incident, n));
  float3 ambientFresnel = f0 + (1.0 - f0) * pow(1.0 - nDotV, 5.0);
  color += SkyColor(reflectionDir) * ambientFresnel * (1.0 - roughness * 0.65) * 0.9;

  color += emissive.rgb * emissive.w;

  float distance = length(input.world - cameraPos.xyz);
  if (fogColorDensity.w > 0.0) {
    float fogAmount = 1.0 - exp(-fogColorDensity.w * distance);
    color = lerp(color, fogColorDensity.rgb, saturate(fogAmount * 0.9));
  }
  return color;
}

float4 PSMain(VSOut input) : SV_Target {
  return float4(Lighting(input), 1.0);
}

float4 PSSky(float4 position : SV_Position) : SV_Target {
  float2 ndc = float2(position.x * screenSize.z * 2.0 - 1.0, 1.0 - position.y * screenSize.w * 2.0);
  float3 dir = normalize(cameraForward.xyz + cameraRightTan.rgb * (ndc.x * cameraRightTan.w) +
                         cameraUpTan.rgb * (ndc.y * cameraUpTan.w));
  return float4(SkyColor(dir), 1.0);
}

float4 VSSky(uint vertexId : SV_VertexID) : SV_Position {
  float2 p = float2((vertexId << 1) & 2, vertexId & 2);
  return float4(p * 2.0 - 1.0, 1.0, 1.0);
}
)HLSL";

struct GpuVertex {
  float position[3];
  float normal[3];
  float uv[2];
};

struct FrameConstants {
  float viewProj[16];
  float lightViewProj[16];
  float lightDirIntensity[4];
  float lightColor[4];
  float cameraPos[4];
  float skyZenith[4];
  float skyHorizon[4];
  float skyGround[4];
  float skySunGlow[4];
  float fogColorDensity[4];
  float cameraRightTan[4];
  float cameraUpTan[4];
  float cameraForward[4];
  float screenSize[4];
};

struct ObjectConstants {
  float world[16];
  float albedoMetallic[4];
  float pbrFlags[4];
  float emissive[4];
};

struct MeshGpu {
  ComPtr<ID3D11Buffer> vertexBuffer;
  ComPtr<ID3D11Buffer> indexBuffer;
  UINT indexCount = 0;
};

Mat4 depthBiasMatrix() {
  Mat4 bias;
  bias.m[10] = 0.5f;  // z' = 0.5z + 0.5w maps GL clip depth [-1,1] to D3D [0,1]
  bias.m[14] = 0.5f;
  return bias;
}

std::string featureLevelName(D3D_FEATURE_LEVEL level) {
  switch (level) {
    case D3D_FEATURE_LEVEL_11_1: return "11_1";
    case D3D_FEATURE_LEVEL_11_0: return "11_0";
    case D3D_FEATURE_LEVEL_10_1: return "10_1";
    case D3D_FEATURE_LEVEL_10_0: return "10_0";
    case D3D_FEATURE_LEVEL_9_3: return "9_3";
    case D3D_FEATURE_LEVEL_9_2: return "9_2";
    case D3D_FEATURE_LEVEL_9_1: return "9_1";
    default: return "unknown";
  }
}

std::string wideToUtf8(const wchar_t* value) {
  if (!value) return {};
  const int size = WideCharToMultiByte(CP_UTF8, 0, value, -1, nullptr, 0, nullptr, nullptr);
  if (size <= 1) return {};
  std::string out(static_cast<size_t>(size - 1), '\0');
  WideCharToMultiByte(CP_UTF8, 0, value, -1, out.data(), size, nullptr, nullptr);
  return out;
}

bool createDevice(ComPtr<ID3D11Device>& device, ComPtr<ID3D11DeviceContext>& context, GpuInfo& info) {
  const D3D_FEATURE_LEVEL requested[] = {D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_1, D3D_FEATURE_LEVEL_10_0};
  const D3D_DRIVER_TYPE drivers[] = {D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP};
  const char* driverNames[] = {"hardware", "warp"};

  for (int attempt = 0; attempt < 2; attempt++) {
    D3D_FEATURE_LEVEL createdLevel = D3D_FEATURE_LEVEL_10_0;
    UINT flags = 0;
    HRESULT hr = D3D11CreateDevice(nullptr, drivers[attempt], nullptr, flags, requested,
                                   static_cast<UINT>(std::size(requested)), D3D11_SDK_VERSION, device.GetAddressOf(),
                                   &createdLevel, context.GetAddressOf());
    if (FAILED(hr)) {
      info.error = "D3D11CreateDevice failed (hr=0x" + std::to_string(static_cast<unsigned long>(hr)) + ")";
      device.Reset();
      context.Reset();
      continue;
    }
    info.available = true;
    info.backend = "d3d11";
    info.driver = driverNames[attempt];
    info.featureLevel = featureLevelName(createdLevel);
    info.error.clear();

    ComPtr<IDXGIDevice> dxgiDevice;
    if (SUCCEEDED(device.As(&dxgiDevice))) {
      ComPtr<IDXGIAdapter> adapter;
      if (SUCCEEDED(dxgiDevice->GetAdapter(adapter.GetAddressOf()))) {
        DXGI_ADAPTER_DESC desc{};
        if (SUCCEEDED(adapter->GetDesc(&desc))) info.device = wideToUtf8(desc.Description);
      }
    }
    if (info.device.empty()) info.device = "unknown adapter";
    return true;
  }
  info.available = false;
  info.backend = "unavailable";
  return false;
}

bool compileShader(const char* entry, const char* target, ComPtr<ID3DBlob>& blob, std::string& error) {
  ComPtr<ID3DBlob> errors;
  const HRESULT hr = D3DCompile(kShaderSource, std::strlen(kShaderSource), "astra_gpu.hlsl", nullptr, nullptr, entry,
                                target, D3DCOMPILE_ENABLE_STRICTNESS | D3DCOMPILE_OPTIMIZATION_LEVEL3, 0,
                                blob.GetAddressOf(), errors.GetAddressOf());
  if (FAILED(hr)) {
    error = std::string("shader compile failed (") + entry + "): ";
    if (errors) error += std::string(static_cast<const char*>(errors->GetBufferPointer()), errors->GetBufferSize());
    return false;
  }
  return true;
}

bool createConstantBuffer(ID3D11Device* device, size_t size, ComPtr<ID3D11Buffer>& buffer, std::string& error) {
  D3D11_BUFFER_DESC desc{};
  desc.ByteWidth = static_cast<UINT>((size + 15) & ~size_t(15));
  desc.Usage = D3D11_USAGE_DYNAMIC;
  desc.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
  desc.CPUAccessFlags = D3D11_CPU_ACCESS_WRITE;
  const HRESULT hr = device->CreateBuffer(&desc, nullptr, buffer.GetAddressOf());
  if (FAILED(hr)) {
    error = "could not create a constant buffer";
    return false;
  }
  return true;
}

bool uploadConstants(ID3D11DeviceContext* context, ID3D11Buffer* buffer, const void* data, size_t size) {
  D3D11_MAPPED_SUBRESOURCE mapped{};
  if (FAILED(context->Map(buffer, 0, D3D11_MAP_WRITE_DISCARD, 0, &mapped))) return false;
  std::memcpy(mapped.pData, data, size);
  context->Unmap(buffer, 0);
  return true;
}

struct DrawItem {
  int mesh = -1;
  int material = -1;
  Mat4 world;
};

void collectDrawItems(const Scene& scene, const Node& node, const Mat4& parent, std::vector<DrawItem>& out) {
  const Mat4 world = parent * node.transform.matrix();
  if (node.mesh >= 0 && node.mesh < static_cast<int>(scene.meshes.size())) {
    out.push_back({node.mesh, node.material >= 0 ? node.material : 0, world});
  }
  for (const Node& child : node.children) collectDrawItems(scene, child, world, out);
}

}  // namespace

GpuInfo gpuProbe() {
  GpuInfo info;
  ComPtr<ID3D11Device> device;
  ComPtr<ID3D11DeviceContext> context;
  if (!createDevice(device, context, info)) {
    info.backend = "unavailable";
    if (info.error.empty()) info.error = "no Direct3D 11 device";
  }
  return info;
}

bool renderSceneGpu(const Scene& scene, const Camera& camera, Framebuffer& target, const RenderOptions& options,
                    GpuInfo* infoOut) {
  GpuInfo info;
  ComPtr<ID3D11Device> device;
  ComPtr<ID3D11DeviceContext> context;
  if (!createDevice(device, context, info)) {
    if (infoOut) *infoOut = info;
    return false;
  }
  auto fail = [&](const std::string& message) {
    info.error = message;
    if (infoOut) *infoOut = info;
    return false;
  };

  if (target.width <= 0 || target.height <= 0) target.resize(1280, 720);
  const int width = target.width;
  const int height = target.height;

  ComPtr<ID3DBlob> vsBlob, psBlob, skyVsBlob, skyPsBlob, shadowVsBlob;
  std::string shaderError;
  if (!compileShader("VSMain", "vs_5_0", vsBlob, shaderError) ||
      !compileShader("PSMain", "ps_5_0", psBlob, shaderError) ||
      !compileShader("VSSky", "vs_5_0", skyVsBlob, shaderError) ||
      !compileShader("PSSky", "ps_5_0", skyPsBlob, shaderError) ||
      !compileShader("VSShadow", "vs_5_0", shadowVsBlob, shaderError)) {
    return fail(shaderError);
  }

  ComPtr<ID3D11VertexShader> vs, skyVs, shadowVs;
  ComPtr<ID3D11PixelShader> ps, skyPs;
  if (FAILED(device->CreateVertexShader(vsBlob->GetBufferPointer(), vsBlob->GetBufferSize(), nullptr, vs.GetAddressOf())) ||
      FAILED(device->CreatePixelShader(psBlob->GetBufferPointer(), psBlob->GetBufferSize(), nullptr, ps.GetAddressOf())) ||
      FAILED(device->CreateVertexShader(skyVsBlob->GetBufferPointer(), skyVsBlob->GetBufferSize(), nullptr, skyVs.GetAddressOf())) ||
      FAILED(device->CreatePixelShader(skyPsBlob->GetBufferPointer(), skyPsBlob->GetBufferSize(), nullptr, skyPs.GetAddressOf())) ||
      FAILED(device->CreateVertexShader(shadowVsBlob->GetBufferPointer(), shadowVsBlob->GetBufferSize(), nullptr,
                                        shadowVs.GetAddressOf()))) {
    return fail("could not create shader objects");
  }

  ComPtr<ID3D11InputLayout> inputLayout;
  const D3D11_INPUT_ELEMENT_DESC layout[] = {
      {"POSITION", 0, DXGI_FORMAT_R32G32B32_FLOAT, 0, 0, D3D11_INPUT_PER_VERTEX_DATA, 0},
      {"NORMAL", 0, DXGI_FORMAT_R32G32B32_FLOAT, 0, 12, D3D11_INPUT_PER_VERTEX_DATA, 0},
      {"TEXCOORD", 0, DXGI_FORMAT_R32G32_FLOAT, 0, 24, D3D11_INPUT_PER_VERTEX_DATA, 0},
  };
  if (FAILED(device->CreateInputLayout(layout, static_cast<UINT>(std::size(layout)), vsBlob->GetBufferPointer(),
                                       vsBlob->GetBufferSize(), inputLayout.GetAddressOf()))) {
    return fail("could not create the vertex input layout");
  }

  // Render target (linear HDR) + depth.
  D3D11_TEXTURE2D_DESC rtDesc{};
  rtDesc.Width = static_cast<UINT>(width);
  rtDesc.Height = static_cast<UINT>(height);
  rtDesc.MipLevels = 1;
  rtDesc.ArraySize = 1;
  rtDesc.Format = DXGI_FORMAT_R32G32B32A32_FLOAT;
  rtDesc.SampleDesc.Count = 1;
  rtDesc.Usage = D3D11_USAGE_DEFAULT;
  rtDesc.BindFlags = D3D11_BIND_RENDER_TARGET;
  ComPtr<ID3D11Texture2D> colorTexture;
  if (FAILED(device->CreateTexture2D(&rtDesc, nullptr, colorTexture.GetAddressOf()))) {
    return fail("could not create the render target texture");
  }
  ComPtr<ID3D11RenderTargetView> rtv;
  if (FAILED(device->CreateRenderTargetView(colorTexture.Get(), nullptr, rtv.GetAddressOf()))) {
    return fail("could not create the render target view");
  }

  D3D11_TEXTURE2D_DESC depthDesc = rtDesc;
  depthDesc.Format = DXGI_FORMAT_D32_FLOAT;
  depthDesc.BindFlags = D3D11_BIND_DEPTH_STENCIL;
  ComPtr<ID3D11Texture2D> depthTexture;
  if (FAILED(device->CreateTexture2D(&depthDesc, nullptr, depthTexture.GetAddressOf()))) {
    return fail("could not create the depth texture");
  }
  ComPtr<ID3D11DepthStencilView> dsv;
  if (FAILED(device->CreateDepthStencilView(depthTexture.Get(), nullptr, dsv.GetAddressOf()))) {
    return fail("could not create the depth stencil view");
  }

  // Shadow map.
  const int shadowSize = std::max(options.shadowMapSize, 128);
  D3D11_TEXTURE2D_DESC shadowDesc{};
  shadowDesc.Width = static_cast<UINT>(shadowSize);
  shadowDesc.Height = static_cast<UINT>(shadowSize);
  shadowDesc.MipLevels = 1;
  shadowDesc.ArraySize = 1;
  shadowDesc.Format = DXGI_FORMAT_R32_TYPELESS;
  shadowDesc.SampleDesc.Count = 1;
  shadowDesc.Usage = D3D11_USAGE_DEFAULT;
  shadowDesc.BindFlags = D3D11_BIND_DEPTH_STENCIL | D3D11_BIND_SHADER_RESOURCE;
  ComPtr<ID3D11Texture2D> shadowTexture;
  if (FAILED(device->CreateTexture2D(&shadowDesc, nullptr, shadowTexture.GetAddressOf()))) {
    return fail("could not create the shadow map texture");
  }
  D3D11_DEPTH_STENCIL_VIEW_DESC shadowDsvDesc{};
  shadowDsvDesc.Format = DXGI_FORMAT_D32_FLOAT;
  shadowDsvDesc.ViewDimension = D3D11_DSV_DIMENSION_TEXTURE2D;
  ComPtr<ID3D11DepthStencilView> shadowDsv;
  if (FAILED(device->CreateDepthStencilView(shadowTexture.Get(), &shadowDsvDesc, shadowDsv.GetAddressOf()))) {
    return fail("could not create the shadow depth view");
  }
  D3D11_SHADER_RESOURCE_VIEW_DESC shadowSrvDesc{};
  shadowSrvDesc.Format = DXGI_FORMAT_R32_FLOAT;
  shadowSrvDesc.ViewDimension = D3D11_SRV_DIMENSION_TEXTURE2D;
  shadowSrvDesc.Texture2D.MipLevels = 1;
  ComPtr<ID3D11ShaderResourceView> shadowSrv;
  if (FAILED(device->CreateShaderResourceView(shadowTexture.Get(), &shadowSrvDesc, shadowSrv.GetAddressOf()))) {
    return fail("could not create the shadow shader view");
  }

  ComPtr<ID3D11SamplerState> linearSampler, comparisonSampler, pointSampler;
  D3D11_SAMPLER_DESC samplerDesc{};
  samplerDesc.Filter = D3D11_FILTER_MIN_MAG_MIP_LINEAR;
  samplerDesc.AddressU = D3D11_TEXTURE_ADDRESS_WRAP;
  samplerDesc.AddressV = D3D11_TEXTURE_ADDRESS_WRAP;
  samplerDesc.AddressW = D3D11_TEXTURE_ADDRESS_WRAP;
  samplerDesc.MaxLOD = D3D11_FLOAT32_MAX;
  if (FAILED(device->CreateSamplerState(&samplerDesc, linearSampler.GetAddressOf()))) return fail("sampler failed");
  samplerDesc.Filter = D3D11_FILTER_COMPARISON_MIN_MAG_LINEAR_MIP_POINT;
  samplerDesc.AddressU = D3D11_TEXTURE_ADDRESS_BORDER;
  samplerDesc.AddressV = D3D11_TEXTURE_ADDRESS_BORDER;
  samplerDesc.AddressW = D3D11_TEXTURE_ADDRESS_BORDER;
  samplerDesc.BorderColor[0] = 1.0f;
  samplerDesc.BorderColor[1] = 1.0f;
  samplerDesc.BorderColor[2] = 1.0f;
  samplerDesc.BorderColor[3] = 1.0f;
  samplerDesc.ComparisonFunc = D3D11_COMPARISON_LESS_EQUAL;
  if (FAILED(device->CreateSamplerState(&samplerDesc, comparisonSampler.GetAddressOf()))) return fail("sampler failed");
  samplerDesc.Filter = D3D11_FILTER_MIN_MAG_MIP_POINT;
  samplerDesc.AddressU = D3D11_TEXTURE_ADDRESS_WRAP;
  samplerDesc.AddressV = D3D11_TEXTURE_ADDRESS_WRAP;
  samplerDesc.AddressW = D3D11_TEXTURE_ADDRESS_WRAP;
  samplerDesc.ComparisonFunc = D3D11_COMPARISON_NEVER;
  if (FAILED(device->CreateSamplerState(&samplerDesc, pointSampler.GetAddressOf()))) return fail("sampler failed");

  ComPtr<ID3D11RasterizerState> solidState, skyState;
  D3D11_RASTERIZER_DESC rasterDesc{};
  rasterDesc.FillMode = D3D11_FILL_SOLID;
  rasterDesc.CullMode = D3D11_CULL_BACK;
  rasterDesc.DepthClipEnable = TRUE;
  if (FAILED(device->CreateRasterizerState(&rasterDesc, solidState.GetAddressOf()))) return fail("rasterizer failed");
  rasterDesc.CullMode = D3D11_CULL_NONE;
  if (FAILED(device->CreateRasterizerState(&rasterDesc, skyState.GetAddressOf()))) return fail("rasterizer failed");

  ComPtr<ID3D11DepthStencilState> depthState, skyDepthState;
  D3D11_DEPTH_STENCIL_DESC depthDescState{};
  depthDescState.DepthEnable = TRUE;
  depthDescState.DepthWriteMask = D3D11_DEPTH_WRITE_MASK_ALL;
  depthDescState.DepthFunc = D3D11_COMPARISON_LESS;
  if (FAILED(device->CreateDepthStencilState(&depthDescState, depthState.GetAddressOf()))) return fail("depth state failed");
  depthDescState.DepthEnable = FALSE;
  depthDescState.DepthWriteMask = D3D11_DEPTH_WRITE_MASK_ZERO;
  if (FAILED(device->CreateDepthStencilState(&depthDescState, skyDepthState.GetAddressOf()))) {
    return fail("depth state failed");
  }

  ComPtr<ID3D11Buffer> frameBuffer, objectBuffer;
  std::string bufferError;
  if (!createConstantBuffer(device.Get(), sizeof(FrameConstants), frameBuffer, bufferError) ||
      !createConstantBuffer(device.Get(), sizeof(ObjectConstants), objectBuffer, bufferError)) {
    return fail(bufferError);
  }

  // Meshes.
  std::vector<MeshGpu> meshes(scene.meshes.size());
  std::vector<GpuVertex> vertexScratch;
  for (size_t m = 0; m < scene.meshes.size(); m++) {
    const Mesh& mesh = scene.meshes[m];
    if (mesh.vertices.empty() || mesh.indices.empty()) continue;
    vertexScratch.resize(mesh.vertices.size());
    for (size_t v = 0; v < mesh.vertices.size(); v++) {
      GpuVertex& vertex = vertexScratch[v];
      vertex.position[0] = mesh.vertices[v].position.x;
      vertex.position[1] = mesh.vertices[v].position.y;
      vertex.position[2] = mesh.vertices[v].position.z;
      vertex.normal[0] = mesh.vertices[v].normal.x;
      vertex.normal[1] = mesh.vertices[v].normal.y;
      vertex.normal[2] = mesh.vertices[v].normal.z;
      vertex.uv[0] = mesh.vertices[v].uv.x;
      vertex.uv[1] = mesh.vertices[v].uv.y;
    }
    D3D11_BUFFER_DESC vbDesc{};
    vbDesc.Usage = D3D11_USAGE_IMMUTABLE;
    vbDesc.ByteWidth = static_cast<UINT>(vertexScratch.size() * sizeof(GpuVertex));
    vbDesc.BindFlags = D3D11_BIND_VERTEX_BUFFER;
    D3D11_SUBRESOURCE_DATA vbData{};
    vbData.pSysMem = vertexScratch.data();
    if (FAILED(device->CreateBuffer(&vbDesc, &vbData, meshes[m].vertexBuffer.GetAddressOf()))) {
      return fail("could not create a vertex buffer");
    }

    D3D11_BUFFER_DESC ibDesc{};
    ibDesc.Usage = D3D11_USAGE_IMMUTABLE;
    ibDesc.ByteWidth = static_cast<UINT>(mesh.indices.size() * sizeof(uint32_t));
    ibDesc.BindFlags = D3D11_BIND_INDEX_BUFFER;
    D3D11_SUBRESOURCE_DATA ibData{};
    ibData.pSysMem = mesh.indices.data();
    if (FAILED(device->CreateBuffer(&ibDesc, &ibData, meshes[m].indexBuffer.GetAddressOf()))) {
      return fail("could not create an index buffer");
    }
    meshes[m].indexCount = static_cast<UINT>(mesh.indices.size());
  }

  // Textures (sRGB so the hardware converts to linear on sample).
  std::vector<ComPtr<ID3D11ShaderResourceView>> textures(scene.textures.size());
  for (size_t t = 0; t < scene.textures.size(); t++) {
    const Image& image = scene.textures[t];
    if (image.empty()) continue;
    std::vector<uint8_t> rgba(static_cast<size_t>(image.width) * image.height * 4, 255);
    for (int y = 0; y < image.height; y++) {
      for (int x = 0; x < image.width; x++) {
        const uint8_t* texel = image.texel(x, y);
        uint8_t* dst = rgba.data() + (static_cast<size_t>(y) * image.width + x) * 4;
        dst[0] = texel[0];
        dst[1] = image.channels >= 3 ? texel[1] : texel[0];
        dst[2] = image.channels >= 3 ? texel[2] : texel[0];
        dst[3] = image.channels == 4 ? texel[3] : 255;
      }
    }
    D3D11_TEXTURE2D_DESC desc{};
    desc.Width = static_cast<UINT>(image.width);
    desc.Height = static_cast<UINT>(image.height);
    desc.MipLevels = 1;
    desc.ArraySize = 1;
    desc.Format = DXGI_FORMAT_R8G8B8A8_UNORM_SRGB;
    desc.SampleDesc.Count = 1;
    desc.Usage = D3D11_USAGE_IMMUTABLE;
    desc.BindFlags = D3D11_BIND_SHADER_RESOURCE;
    D3D11_SUBRESOURCE_DATA data{};
    data.pSysMem = rgba.data();
    data.SysMemPitch = static_cast<UINT>(image.width * 4);
    ComPtr<ID3D11Texture2D> texture;
    if (FAILED(device->CreateTexture2D(&desc, &data, texture.GetAddressOf()))) continue;
    if (FAILED(device->CreateShaderResourceView(texture.Get(), nullptr, textures[t].GetAddressOf()))) continue;
  }
  D3D11_TEXTURE2D_DESC whiteDesc{};
  whiteDesc.Width = 1;
  whiteDesc.Height = 1;
  whiteDesc.MipLevels = 1;
  whiteDesc.ArraySize = 1;
  whiteDesc.Format = DXGI_FORMAT_R8G8B8A8_UNORM_SRGB;
  whiteDesc.SampleDesc.Count = 1;
  whiteDesc.Usage = D3D11_USAGE_IMMUTABLE;
  whiteDesc.BindFlags = D3D11_BIND_SHADER_RESOURCE;
  const uint8_t whitePixel[4] = {255, 255, 255, 255};
  D3D11_SUBRESOURCE_DATA whiteData{};
  whiteData.pSysMem = whitePixel;
  whiteData.SysMemPitch = 4;
  ComPtr<ID3D11Texture2D> whiteTexture;
  ComPtr<ID3D11ShaderResourceView> whiteSrv;
  if (FAILED(device->CreateTexture2D(&whiteDesc, &whiteData, whiteTexture.GetAddressOf())) ||
      FAILED(device->CreateShaderResourceView(whiteTexture.Get(), nullptr, whiteSrv.GetAddressOf()))) {
    return fail("could not create the default white texture");
  }

  // Scene graph flattening.
  std::vector<DrawItem> drawItems;
  for (const Node& root : scene.roots) collectDrawItems(scene, root, Mat4::identity(), drawItems);

  // Light matrices (biased to D3D's 0..1 depth range).
  const AABB bounds = shadowFocusBounds(scene);
  const Vec3 center = bounds.empty() ? Vec3{0, 0, 0} : bounds.center();
  const float radius = bounds.empty() ? 1.0f : std::max(length(bounds.size()) * 0.5f, 1.0f);
  const Vec3 lightDir = normalize(scene.sun.direction);
  Vec3 up{0, 1, 0};
  if (std::fabs(dot(normalize(-lightDir), up)) > 0.98f) up = Vec3{0, 0, 1};
  const Mat4 lightView = Mat4::lookAt(center - lightDir * (radius * 2.5f), center, up);
  const Mat4 lightProj =
      Mat4::orthographic(-radius * 1.15f, radius * 1.15f, -radius * 1.15f, radius * 1.15f, 0.05f, radius * 5.0f);
  const Mat4 bias = depthBiasMatrix();
  const Mat4 lightViewProj = bias * (lightProj * lightView);

  const float aspect = static_cast<float>(width) / static_cast<float>(height);
  const Mat4 viewProj = bias * (camera.projection(aspect) * camera.view());

  const bool shadows = options.shadows && scene.post.shadows;

  FrameConstants frame{};
  std::memcpy(frame.viewProj, viewProj.m, sizeof(frame.viewProj));
  std::memcpy(frame.lightViewProj, lightViewProj.m, sizeof(frame.lightViewProj));
  frame.lightDirIntensity[0] = -lightDir.x;
  frame.lightDirIntensity[1] = -lightDir.y;
  frame.lightDirIntensity[2] = -lightDir.z;
  frame.lightDirIntensity[3] = scene.sun.intensity;
  frame.lightColor[0] = scene.sun.color.x;
  frame.lightColor[1] = scene.sun.color.y;
  frame.lightColor[2] = scene.sun.color.z;
  frame.lightColor[3] = shadows ? static_cast<float>(shadowSize) : 0.0f;
  frame.cameraPos[0] = camera.position.x;
  frame.cameraPos[1] = camera.position.y;
  frame.cameraPos[2] = camera.position.z;
  frame.cameraPos[3] = 1.0f;
  frame.skyZenith[0] = scene.sky.zenith.x;
  frame.skyZenith[1] = scene.sky.zenith.y;
  frame.skyZenith[2] = scene.sky.zenith.z;
  frame.skyHorizon[0] = scene.sky.horizon.x;
  frame.skyHorizon[1] = scene.sky.horizon.y;
  frame.skyHorizon[2] = scene.sky.horizon.z;
  frame.skyGround[0] = scene.sky.ground.x;
  frame.skyGround[1] = scene.sky.ground.y;
  frame.skyGround[2] = scene.sky.ground.z;
  frame.skySunGlow[0] = scene.sky.sunColor.x;
  frame.skySunGlow[1] = scene.sky.sunColor.y;
  frame.skySunGlow[2] = scene.sky.sunColor.z;
  frame.skySunGlow[3] = scene.sky.sunGlow;
  frame.fogColorDensity[0] = scene.fog.color.x;
  frame.fogColorDensity[1] = scene.fog.color.y;
  frame.fogColorDensity[2] = scene.fog.color.z;
  frame.fogColorDensity[3] = scene.fog.enabled ? scene.fog.density : 0.0f;

  const Vec3 forward = normalize(camera.target - camera.position);
  Vec3 right = normalize(cross(forward, camera.up));
  if (length(right) < kEpsilon) right = Vec3{1, 0, 0};
  const Vec3 cameraUp = cross(right, forward);
  const float tanHalf = std::tan(radians(camera.fovYDegrees) * 0.5f);
  frame.cameraRightTan[0] = right.x;
  frame.cameraRightTan[1] = right.y;
  frame.cameraRightTan[2] = right.z;
  frame.cameraRightTan[3] = tanHalf * aspect;
  frame.cameraUpTan[0] = cameraUp.x;
  frame.cameraUpTan[1] = cameraUp.y;
  frame.cameraUpTan[2] = cameraUp.z;
  frame.cameraUpTan[3] = tanHalf;
  frame.cameraForward[0] = forward.x;
  frame.cameraForward[1] = forward.y;
  frame.cameraForward[2] = forward.z;
  frame.cameraForward[3] = 0.0f;
  frame.screenSize[0] = static_cast<float>(width);
  frame.screenSize[1] = static_cast<float>(height);
  frame.screenSize[2] = 1.0f / static_cast<float>(width);
  frame.screenSize[3] = 1.0f / static_cast<float>(height);

  if (!uploadConstants(context.Get(), frameBuffer.Get(), &frame, sizeof(frame))) return fail("constant upload failed");

  const float clearColor[4] = {0.0f, 0.0f, 0.0f, 1.0f};

  // --- Shadow pass ---------------------------------------------------------
  if (shadows) {
    context->OMSetRenderTargets(0, nullptr, shadowDsv.Get());
    context->ClearDepthStencilView(shadowDsv.Get(), D3D11_CLEAR_DEPTH, 1.0f, 0);
    D3D11_VIEWPORT viewport{0.0f, 0.0f, static_cast<float>(shadowSize), static_cast<float>(shadowSize), 0.0f, 1.0f};
    context->RSSetViewports(1, &viewport);
    context->RSSetState(solidState.Get());
    context->OMSetDepthStencilState(depthState.Get(), 0);
    context->IASetInputLayout(inputLayout.Get());
    context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    context->VSSetShader(shadowVs.Get(), nullptr, 0);
    context->PSSetShader(nullptr, nullptr, 0);
    context->VSSetConstantBuffers(0, 1, frameBuffer.GetAddressOf());
    context->VSSetConstantBuffers(1, 1, objectBuffer.GetAddressOf());

    for (const DrawItem& item : drawItems) {
      const MeshGpu& gpuMesh = meshes[static_cast<size_t>(item.mesh)];
      if (!gpuMesh.vertexBuffer || gpuMesh.indexCount == 0) continue;
      ObjectConstants object{};
      std::memcpy(object.world, item.world.m, sizeof(object.world));
      object.albedoMetallic[0] = 1.0f;
      object.albedoMetallic[1] = 1.0f;
      object.albedoMetallic[2] = 1.0f;
      object.albedoMetallic[3] = 0.0f;
      object.pbrFlags[0] = 0.5f;
      if (!uploadConstants(context.Get(), objectBuffer.Get(), &object, sizeof(object))) return fail("constant upload failed");
      const UINT stride = sizeof(GpuVertex);
      const UINT offset = 0;
      context->IASetVertexBuffers(0, 1, gpuMesh.vertexBuffer.GetAddressOf(), &stride, &offset);
      context->IASetIndexBuffer(gpuMesh.indexBuffer.Get(), DXGI_FORMAT_R32_UINT, 0);
      context->DrawIndexed(gpuMesh.indexCount, 0, 0);
    }
  }

  // --- Main pass -----------------------------------------------------------
  ID3D11RenderTargetView* rtvs[] = {rtv.Get()};
  context->OMSetRenderTargets(1, rtvs, dsv.Get());
  context->ClearRenderTargetView(rtv.Get(), clearColor);
  context->ClearDepthStencilView(dsv.Get(), D3D11_CLEAR_DEPTH, 1.0f, 0);
  D3D11_VIEWPORT viewport{0.0f, 0.0f, static_cast<float>(width), static_cast<float>(height), 0.0f, 1.0f};
  context->RSSetViewports(1, &viewport);

  ID3D11ShaderResourceView* shadowViews[] = {shadowSrv.Get()};
  context->PSSetShaderResources(1, 1, shadowViews);
  ID3D11SamplerState* samplers[] = {linearSampler.Get(), comparisonSampler.Get()};
  context->PSSetSamplers(0, 2, samplers);
  context->VSSetConstantBuffers(0, 1, frameBuffer.GetAddressOf());
  context->PSSetConstantBuffers(0, 1, frameBuffer.GetAddressOf());
  context->VSSetConstantBuffers(1, 1, objectBuffer.GetAddressOf());
  context->PSSetConstantBuffers(1, 1, objectBuffer.GetAddressOf());

  // Sky.
  context->RSSetState(skyState.Get());
  context->OMSetDepthStencilState(skyDepthState.Get(), 0);
  context->IASetInputLayout(nullptr);
  context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
  context->VSSetShader(skyVs.Get(), nullptr, 0);
  context->PSSetShader(skyPs.Get(), nullptr, 0);
  context->Draw(3, 0);

  // Geometry.
  context->RSSetState(solidState.Get());
  context->OMSetDepthStencilState(depthState.Get(), 0);
  context->IASetInputLayout(inputLayout.Get());
  context->VSSetShader(vs.Get(), nullptr, 0);
  context->PSSetShader(ps.Get(), nullptr, 0);
  ID3D11ShaderResourceView* whiteView[] = {whiteSrv.Get()};
  context->PSSetShaderResources(0, 1, whiteView);
  context->PSSetSamplers(0, 1, samplers);

  int drawnTriangles = 0;
  for (const DrawItem& item : drawItems) {
    const MeshGpu& gpuMesh = meshes[static_cast<size_t>(item.mesh)];
    if (!gpuMesh.vertexBuffer || gpuMesh.indexCount == 0) continue;
    const Material& material = (item.material >= 0 && item.material < static_cast<int>(scene.materials.size()))
                                   ? scene.materials[static_cast<size_t>(item.material)]
                                   : Material{};
    ObjectConstants object{};
    std::memcpy(object.world, item.world.m, sizeof(object.world));
    object.albedoMetallic[0] = material.albedo.x;
    object.albedoMetallic[1] = material.albedo.y;
    object.albedoMetallic[2] = material.albedo.z;
    object.albedoMetallic[3] = material.metallic;
    object.pbrFlags[0] = material.roughness;
    object.pbrFlags[1] = material.emissiveStrength;
    object.pbrFlags[2] = (material.albedoTexture >= 0 && material.albedoTexture < static_cast<int>(textures.size()) &&
                          textures[static_cast<size_t>(material.albedoTexture)])
                             ? 1.0f
                             : 0.0f;
    object.pbrFlags[3] = material.checkerScale;
    object.emissive[0] = material.emissive.x;
    object.emissive[1] = material.emissive.y;
    object.emissive[2] = material.emissive.z;
    object.emissive[3] = material.emissiveStrength;

    if (!uploadConstants(context.Get(), objectBuffer.Get(), &object, sizeof(object))) return fail("constant upload failed");
    ID3D11ShaderResourceView* view = (object.pbrFlags[2] > 0.5f)
                                         ? textures[static_cast<size_t>(material.albedoTexture)].Get()
                                         : whiteSrv.Get();
    ID3D11ShaderResourceView* views[] = {view};
    context->PSSetShaderResources(0, 1, views);

    const UINT stride = sizeof(GpuVertex);
    const UINT offset = 0;
    context->IASetVertexBuffers(0, 1, gpuMesh.vertexBuffer.GetAddressOf(), &stride, &offset);
    context->IASetIndexBuffer(gpuMesh.indexBuffer.Get(), DXGI_FORMAT_R32_UINT, 0);
    context->DrawIndexed(gpuMesh.indexCount, 0, 0);
    drawnTriangles += static_cast<int>(gpuMesh.indexCount / 3);
  }

  // --- Readback ------------------------------------------------------------
  D3D11_TEXTURE2D_DESC stagingDesc = rtDesc;
  stagingDesc.Usage = D3D11_USAGE_STAGING;
  stagingDesc.BindFlags = 0;
  stagingDesc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
  ComPtr<ID3D11Texture2D> staging;
  if (FAILED(device->CreateTexture2D(&stagingDesc, nullptr, staging.GetAddressOf()))) {
    return fail("could not create the readback texture");
  }
  context->CopyResource(staging.Get(), colorTexture.Get());
  D3D11_MAPPED_SUBRESOURCE mapped{};
  if (FAILED(context->Map(staging.Get(), 0, D3D11_MAP_READ, 0, &mapped))) return fail("could not map the readback texture");

  target.resize(width, height);
  for (int y = 0; y < height; y++) {
    const float* src = reinterpret_cast<const float*>(static_cast<const uint8_t*>(mapped.pData) + static_cast<size_t>(y) * mapped.RowPitch);
    float* dst = target.color.data() + static_cast<size_t>(y) * width * 3;
    for (int x = 0; x < width; x++) {
      dst[x * 3 + 0] = src[x * 4 + 0];
      dst[x * 3 + 1] = src[x * 4 + 1];
      dst[x * 3 + 2] = src[x * 4 + 2];
    }
  }
  context->Unmap(staging.Get(), 0);

  info.error.clear();
  if (infoOut) {
    *infoOut = info;
    infoOut->device += " (" + std::to_string(drawnTriangles) + " triangles)";
  }
  (void)drawnTriangles;
  return true;
}

}  // namespace astra

#else  // Non-Windows builds: the backend is honestly unavailable.

namespace astra {

GpuInfo gpuProbe() {
  GpuInfo info;
  info.backend = "unavailable";
  info.error = "the Direct3D 11 backend is only built on Windows";
  return info;
}

bool renderSceneGpu(const Scene&, const Camera&, Framebuffer&, const RenderOptions&, GpuInfo* info) {
  GpuInfo result;
  result.backend = "unavailable";
  result.error = "the Direct3D 11 backend is only built on Windows";
  if (info) *info = result;
  return false;
}

}  // namespace astra

#endif
