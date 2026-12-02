#include "astra/gltf.hpp"

#include <array>

#include <algorithm>
#include <cmath>
#include <functional>
#include <cstdio>
#include <cstring>
#include <map>

#include "astra/image.hpp"
#include "astra/json.hpp"

namespace astra {
namespace {

bool readBinaryFile(const std::string& path, std::vector<uint8_t>& out) {
  std::FILE* file = std::fopen(path.c_str(), "rb");
  if (!file) return false;
  std::fseek(file, 0, SEEK_END);
  const long size = std::ftell(file);
  std::fseek(file, 0, SEEK_SET);
  if (size < 0) {
    std::fclose(file);
    return false;
  }
  out.resize(static_cast<size_t>(size));
  const size_t read = size > 0 ? std::fread(out.data(), 1, out.size(), file) : 0;
  std::fclose(file);
  out.resize(read);
  return true;
}

std::string directoryOf(const std::string& path) {
  const size_t slash = path.find_last_of("/\\");
  return slash == std::string::npos ? std::string() : path.substr(0, slash + 1);
}

std::string baseName(const std::string& path) {
  const size_t slash = path.find_last_of("/\\");
  std::string name = slash == std::string::npos ? path : path.substr(slash + 1);
  const size_t dot = name.find_last_of('.');
  if (dot != std::string::npos) name = name.substr(0, dot);
  return name;
}

int componentSize(int type) {
  switch (type) {
    case 5120:  // BYTE
    case 5121:  // UNSIGNED_BYTE
      return 1;
    case 5122:  // SHORT
    case 5123:  // UNSIGNED_SHORT
      return 2;
    case 5125:  // UNSIGNED_INT
    case 5126:  // FLOAT
      return 4;
    default:
      return 0;
  }
}

int componentCount(const std::string& type) {
  if (type == "SCALAR") return 1;
  if (type == "VEC2") return 2;
  if (type == "VEC3") return 3;
  if (type == "VEC4") return 4;
  if (type == "MAT4") return 16;
  return 0;
}

struct GltfContext {
  explicit GltfContext(const JsonValue& document) : root(document) {}

  const JsonValue& root;
  std::vector<std::vector<uint8_t>> buffers;
  std::vector<Image> images;
  std::vector<int> textureToImage;
  std::string baseDir;
  std::string sourcePath;
  std::vector<std::string>* warnings = nullptr;

  const JsonValue& accessors() const { return root["accessors"]; }
  const JsonValue& bufferViews() const { return root["bufferViews"]; }

  bool accessorBytes(int index, const uint8_t*& data, size_t& stride, size_t& count, std::string& error) const {
    const JsonValue& accessor = accessors().at(static_cast<size_t>(index));
    if (accessor.isNull()) {
      error = "accessor " + std::to_string(index) + " is missing";
      return false;
    }
    const int viewIndex = accessor["bufferView"].integer(-1);
    if (viewIndex < 0) {
      error = "sparse accessors are not supported";
      return false;
    }
    const JsonValue& view = bufferViews().at(static_cast<size_t>(viewIndex));
    const int bufferIndex = view["buffer"].integer(-1);
    if (bufferIndex < 0 || bufferIndex >= static_cast<int>(buffers.size())) {
      error = "buffer view points at a missing buffer";
      return false;
    }
    const auto& buffer = buffers[static_cast<size_t>(bufferIndex)];
    const size_t viewOffset = static_cast<size_t>(view["byteOffset"].num(0));
    const size_t accessorOffset = static_cast<size_t>(accessor["byteOffset"].num(0));
    const int components = componentCount(accessor["type"].str());
    const int size = componentSize(accessor["componentType"].integer(5126));
    if (components <= 0 || size <= 0) {
      error = "unsupported accessor layout";
      return false;
    }
    size_t elementStride = static_cast<size_t>(view["byteStride"].num(0));
    if (elementStride == 0) elementStride = static_cast<size_t>(components * size);
    const size_t viewLength = static_cast<size_t>(view["byteLength"].num(static_cast<double>(buffer.size())));
    count = static_cast<size_t>(accessor["count"].num(0));
    if (count == 0 || viewOffset + accessorOffset + elementStride * (count - 1) + static_cast<size_t>(components * size) >
                          viewOffset + viewLength) {
      if (count > 0) {
        error = "accessor " + std::to_string(index) + " overruns its buffer view";
        return false;
      }
    }
    if (viewOffset + accessorOffset + elementStride * count > buffer.size() + elementStride) {
      error = "accessor " + std::to_string(index) + " overruns its buffer";
      return false;
    }
    data = buffer.data() + viewOffset + accessorOffset;
    stride = elementStride;
    return true;
  }

  bool readFloats(int index, int components, std::vector<float>& out, std::string& error) const {
    const uint8_t* data = nullptr;
    size_t stride = 0;
    size_t count = 0;
    if (!accessorBytes(index, data, stride, count, error)) return false;
    const JsonValue& accessor = accessors().at(static_cast<size_t>(index));
    const int componentType = accessor["componentType"].integer(5126);
    const bool normalized = accessor["normalized"].isBool() && accessor["normalized"].boolean;
    out.resize(count * static_cast<size_t>(components));
    for (size_t i = 0; i < count; i++) {
      const uint8_t* element = data + stride * i;
      for (int c = 0; c < components; c++) {
        float value = 0.0f;
        switch (componentType) {
          case 5126: {
            std::memcpy(&value, element + c * 4, 4);
            break;
          }
          case 5121: value = static_cast<float>(element[c]); break;
          case 5123: {
            uint16_t raw = 0;
            std::memcpy(&raw, element + c * 2, 2);
            value = static_cast<float>(raw);
            break;
          }
          case 5125: {
            uint32_t raw = 0;
            std::memcpy(&raw, element + c * 4, 4);
            value = static_cast<float>(raw);
            break;
          }
          case 5122: {
            int16_t raw = 0;
            std::memcpy(&raw, element + c * 2, 2);
            value = static_cast<float>(raw);
            break;
          }
          case 5120: value = static_cast<float>(static_cast<int8_t>(element[c])); break;
          default: value = 0.0f; break;
        }
        if (normalized) {
          switch (componentType) {
            case 5121: value /= 255.0f; break;
            case 5123: value /= 65535.0f; break;
            case 5122: value /= 32767.0f; break;
            case 5120: value /= 127.0f; break;
            default: break;
          }
        }
        out[i * static_cast<size_t>(components) + static_cast<size_t>(c)] = value;
      }
    }
    return true;
  }

  bool readIndices(int index, std::vector<uint32_t>& out, std::string& error) const {
    const uint8_t* data = nullptr;
    size_t stride = 0;
    size_t count = 0;
    if (!accessorBytes(index, data, stride, count, error)) return false;
    const int componentType = accessors().at(static_cast<size_t>(index))["componentType"].integer(5123);
    out.resize(count);
    for (size_t i = 0; i < count; i++) {
      const uint8_t* element = data + stride * i;
      switch (componentType) {
        case 5121: out[i] = element[0]; break;
        case 5123: {
          uint16_t raw = 0;
          std::memcpy(&raw, element, 2);
          out[i] = raw;
          break;
        }
        case 5125: {
          uint32_t raw = 0;
          std::memcpy(&raw, element, 4);
          out[i] = raw;
          break;
        }
        default:
          error = "unsupported index component type";
          return false;
      }
    }
    return true;
  }
};

Vec3 readVec3(const JsonValue& value, const Vec3& fallback) {
  if (!value.isArray() || value.size() < 3) return fallback;
  return {static_cast<float>(value.at(0).num(fallback.x)), static_cast<float>(value.at(1).num(fallback.y)),
          static_cast<float>(value.at(2).num(fallback.z))};
}

Mat4 nodeLocalMatrix(const JsonValue& node) {
  const JsonValue& matrix = node["matrix"];
  if (matrix.isArray() && matrix.size() == 16) {
    Mat4 out;
    for (int i = 0; i < 16; i++) out.m[i] = static_cast<float>(matrix.at(static_cast<size_t>(i)).num(0));
    return out;
  }
  const Vec3 translation = readVec3(node["translation"], Vec3{0, 0, 0});
  const Vec3 scale = readVec3(node["scale"], Vec3{1, 1, 1});
  Quat rotation;
  const JsonValue& r = node["rotation"];
  if (r.isArray() && r.size() == 4) {
    rotation = Quat(static_cast<float>(r.at(0).num(0)), static_cast<float>(r.at(1).num(0)),
                    static_cast<float>(r.at(2).num(0)), static_cast<float>(r.at(3).num(1)));
  }
  return Mat4::trs(translation, rotation, scale);
}

void decompose(const Mat4& matrix, Transform& out) {
  out.position = {matrix.m[12], matrix.m[13], matrix.m[14]};
  Vec3 axisX{matrix.m[0], matrix.m[1], matrix.m[2]};
  Vec3 axisY{matrix.m[4], matrix.m[5], matrix.m[6]};
  Vec3 axisZ{matrix.m[8], matrix.m[9], matrix.m[10]};
  const float sx = length(axisX);
  const float sy = length(axisY);
  const float sz = length(axisZ);
  out.scale = {sx, sy, sz};
  if (sx > 1e-8f) axisX = axisX * (1.0f / sx);
  if (sy > 1e-8f) axisY = axisY * (1.0f / sy);
  if (sz > 1e-8f) axisZ = axisZ * (1.0f / sz);

  const float m00 = axisX.x, m01 = axisY.x, m02 = axisZ.x;
  const float m10 = axisX.y, m11 = axisY.y, m12 = axisZ.y;
  const float m20 = axisX.z, m21 = axisY.z, m22 = axisZ.z;
  const float trace = m00 + m11 + m22;
  Quat q;
  if (trace > 0.0f) {
    const float s = std::sqrt(trace + 1.0f) * 2.0f;
    q.w = 0.25f * s;
    q.x = (m21 - m12) / s;
    q.y = (m02 - m20) / s;
    q.z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const float s = std::sqrt(1.0f + m00 - m11 - m22) * 2.0f;
    q.w = (m21 - m12) / s;
    q.x = 0.25f * s;
    q.y = (m01 + m10) / s;
    q.z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const float s = std::sqrt(1.0f + m11 - m00 - m22) * 2.0f;
    q.w = (m02 - m20) / s;
    q.x = (m01 + m10) / s;
    q.y = 0.25f * s;
    q.z = (m12 + m21) / s;
  } else {
    const float s = std::sqrt(1.0f + m22 - m00 - m11) * 2.0f;
    q.w = (m10 - m01) / s;
    q.x = (m02 + m20) / s;
    q.y = (m12 + m21) / s;
    q.z = 0.25f * s;
  }
  const float qlen = std::sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  if (qlen > 1e-8f) {
    q.x /= qlen;
    q.y /= qlen;
    q.z /= qlen;
    q.w /= qlen;
  } else {
    q = Quat::identity();
  }
  out.rotation = q;
}

void computeNormals(Mesh& mesh) {
  for (Vertex& vertex : mesh.vertices) vertex.normal = Vec3{0, 0, 0};
  for (size_t i = 0; i + 2 < mesh.indices.size(); i += 3) {
    Vertex& a = mesh.vertices[mesh.indices[i]];
    Vertex& b = mesh.vertices[mesh.indices[i + 1]];
    Vertex& c = mesh.vertices[mesh.indices[i + 2]];
    const Vec3 normal = cross(b.position - a.position, c.position - a.position);
    a.normal += normal;
    b.normal += normal;
    c.normal += normal;
  }
  for (Vertex& vertex : mesh.vertices) {
    const float len = length(vertex.normal);
    vertex.normal = len > 1e-8f ? vertex.normal * (1.0f / len) : Vec3{0, 1, 0};
  }
}

bool loadImagePayload(GltfContext& ctx, const JsonValue& image, Image& out) {
  std::vector<uint8_t> payload;
  const std::string uri = image["uri"].isString() ? image["uri"].str() : std::string();
  if (!uri.empty()) {
    if (uri.rfind("data:", 0) == 0) {
      const size_t comma = uri.find(',');
      if (comma == std::string::npos) return false;
      payload = decodeBase64(uri.substr(comma + 1));
    } else if (!readBinaryFile(ctx.baseDir + uri, payload)) {
      if (ctx.warnings) ctx.warnings->push_back("texture file not found: " + uri);
      return false;
    }
  } else if (image["bufferView"].isNumber()) {
    const int viewIndex = image["bufferView"].integer(-1);
    const JsonValue& views = ctx.root["bufferViews"];
    if (viewIndex < 0 || viewIndex >= static_cast<int>(views.size())) return false;
    const JsonValue& view = views.at(static_cast<size_t>(viewIndex));
    const int bufferIndex = view["buffer"].integer(-1);
    if (bufferIndex < 0 || bufferIndex >= static_cast<int>(ctx.buffers.size())) return false;
    const auto& buffer = ctx.buffers[static_cast<size_t>(bufferIndex)];
    const size_t offset = static_cast<size_t>(view["byteOffset"].num(0));
    const size_t length = static_cast<size_t>(view["byteLength"].num(0));
    if (offset + length > buffer.size()) return false;
    payload.assign(buffer.begin() + static_cast<long>(offset), buffer.begin() + static_cast<long>(offset + length));
  } else {
    return false;
  }
  if (payload.size() >= 2 && payload[0] == 0xff && payload[1] == 0xd8) {
    if (ctx.warnings) ctx.warnings->push_back("JPEG textures are not decoded by the native engine yet");
    return false;
  }
  std::string error;
  out = decodePng(payload.data(), payload.size(), &error);
  if (out.empty()) {
    if (ctx.warnings) ctx.warnings->push_back("could not decode texture: " + error);
    return false;
  }
  return true;
}

}  // namespace

GltfImportResult loadGltfFile(const std::string& path) {
  GltfImportResult result;
  std::vector<uint8_t> bytes;
  if (!readBinaryFile(path, bytes)) {
    result.error = "could not open " + path;
    return result;
  }
  const std::string directory = directoryOf(path);
  const std::string name = baseName(path);

  if (bytes.size() >= 12) {
    uint32_t magic = 0, version = 0, total = 0;
    std::memcpy(&magic, bytes.data(), 4);
    std::memcpy(&version, bytes.data() + 4, 4);
    std::memcpy(&total, bytes.data() + 8, 4);
    if (magic == 0x46546c67u) {  // "glTF"
      if (version != 2) {
        result.error = "only glTF 2.0 is supported";
        return result;
      }
      size_t offset = 12;
      std::string json;
      std::vector<uint8_t> binary;
      while (offset + 8 <= bytes.size()) {
        uint32_t chunkLength = 0, chunkType = 0;
        std::memcpy(&chunkLength, bytes.data() + offset, 4);
        std::memcpy(&chunkType, bytes.data() + offset + 4, 4);
        offset += 8;
        if (offset + chunkLength > bytes.size()) break;
        if (chunkType == 0x4e4f534au) {  // JSON
          json.assign(reinterpret_cast<const char*>(bytes.data() + offset), chunkLength);
        } else if (chunkType == 0x004e4942u) {  // BIN
          binary.assign(bytes.begin() + static_cast<long>(offset), bytes.begin() + static_cast<long>(offset + chunkLength));
        }
        offset += chunkLength;
      }
      if (json.empty()) {
        result.error = "GLB has no JSON chunk";
        return result;
      }
      return loadGltf(json, binary.empty() ? nullptr : &binary, directory, name, path);
    }
  }
  const std::string text(bytes.begin(), bytes.end());
  return loadGltf(text, nullptr, directory, name, path);
}

GltfImportResult loadGltf(const std::string& json, const std::vector<uint8_t>* binary, const std::string& baseDir,
                          const std::string& name, const std::string& sourcePath) {
  GltfImportResult result;
  JsonValue root;
  std::string parseError;
  if (!parseJson(json, root, &parseError)) {
    result.error = "invalid glTF JSON: " + parseError;
    return result;
  }
  if (!root.isObject()) {
    result.error = "glTF root is not an object";
    return result;
  }
  if (root["asset"]["version"].isString() && root["asset"]["version"].str().rfind("2.", 0) != 0) {
    result.error = "only glTF 2.0 is supported (found " + root["asset"]["version"].str() + ")";
    return result;
  }

  GltfContext ctx(root);
  ctx.baseDir = baseDir;
  ctx.sourcePath = sourcePath;
  ctx.warnings = &result.warnings;
  result.scene.name = name;

  // --- Buffers -------------------------------------------------------------
  const JsonValue& buffers = root["buffers"];
  ctx.buffers.resize(buffers.size());
  for (size_t i = 0; i < buffers.size(); i++) {
    const JsonValue& buffer = buffers.at(i);
    const std::string uri = buffer["uri"].isString() ? buffer["uri"].str() : std::string();
    if (uri.empty()) {
      if (binary) {
        ctx.buffers[i] = *binary;
      } else {
        result.warnings.push_back("buffer " + std::to_string(i) + " has no data");
      }
    } else if (uri.rfind("data:", 0) == 0) {
      const size_t comma = uri.find(',');
      if (comma != std::string::npos) ctx.buffers[i] = decodeBase64(uri.substr(comma + 1));
    } else if (!readBinaryFile(baseDir + uri, ctx.buffers[i])) {
      result.error = "could not load buffer: " + uri;
      return result;
    }
  }

  // --- Textures ------------------------------------------------------------
  const JsonValue& textures = root["textures"];
  ctx.textureToImage.assign(textures.size(), -1);
  std::vector<int> imageToTexture(root["images"].size(), -1);
  for (size_t i = 0; i < textures.size(); i++) {
    const int imageIndex = textures.at(i)["source"].integer(-1);
    if (imageIndex < 0 || imageIndex >= static_cast<int>(root["images"].size())) continue;
    if (imageToTexture[static_cast<size_t>(imageIndex)] < 0) {
      Image image;
      if (loadImagePayload(ctx, root["images"].at(static_cast<size_t>(imageIndex)), image)) {
        imageToTexture[static_cast<size_t>(imageIndex)] = result.scene.addTexture(std::move(image));
        result.textures++;
      }
    }
    ctx.textureToImage[i] = imageToTexture[static_cast<size_t>(imageIndex)];
  }

  // --- Materials -----------------------------------------------------------
  const JsonValue& materials = root["materials"];
  std::vector<int> materialMap(materials.size(), -1);
  for (size_t i = 0; i < materials.size(); i++) {
    const JsonValue& source = materials.at(i);
    Material material;
    material.name = source["name"].isString() ? source["name"].str() : "Material " + std::to_string(i);
    const JsonValue& pbr = source["pbrMetallicRoughness"];
    material.albedo = readVec3(pbr["baseColorFactor"], Vec3{1, 1, 1});
    const JsonValue& baseTexture = pbr["baseColorTexture"];
    if (baseTexture.isObject()) {
      const int textureIndex = baseTexture["index"].integer(-1);
      if (textureIndex >= 0 && textureIndex < static_cast<int>(ctx.textureToImage.size())) {
        material.albedoTexture = ctx.textureToImage[static_cast<size_t>(textureIndex)];
      }
    }
    material.metallic = static_cast<float>(pbr["metallicFactor"].num(1.0));
    material.roughness = static_cast<float>(pbr["roughnessFactor"].num(1.0));
    material.emissive = readVec3(source["emissiveFactor"], Vec3{0, 0, 0});
    const float emissiveMax = std::max({material.emissive.x, material.emissive.y, material.emissive.z});
    material.emissiveStrength = emissiveMax > 1e-4f ? 1.0f : 0.0f;
    materialMap[i] = result.scene.addMaterial(material);
    result.materials++;
  }

  // --- Meshes --------------------------------------------------------------
  const JsonValue& meshes = root["meshes"];
  std::vector<std::vector<std::pair<int, int>>> meshPrimitives(meshes.size());
  for (size_t m = 0; m < meshes.size(); m++) {
    const JsonValue& gltfMesh = meshes.at(m);
    const JsonValue& primitives = gltfMesh["primitives"];
    for (size_t p = 0; p < primitives.size(); p++) {
      const JsonValue& primitive = primitives.at(p);
      const int mode = primitive["mode"].integer(4);
      if (mode != 4) {
        result.warnings.push_back("mesh " + std::to_string(m) + " uses non-triangle mode " + std::to_string(mode));
        continue;
      }
      const JsonValue& attributes = primitive["attributes"];
      const int positionAccessor = attributes["POSITION"].integer(-1);
      if (positionAccessor < 0) continue;
      std::vector<float> positions;
      std::string error;
      if (!ctx.readFloats(positionAccessor, 3, positions, error)) {
        result.warnings.push_back("mesh " + std::to_string(m) + ": " + error);
        continue;
      }
      std::vector<float> normals;
      const int normalAccessor = attributes["NORMAL"].integer(-1);
      if (normalAccessor >= 0) {
        std::string normalError;
        if (!ctx.readFloats(normalAccessor, 3, normals, normalError)) normals.clear();
      }
      std::vector<float> uvs;
      const int uvAccessor = attributes["TEXCOORD_0"].integer(-1);
      if (uvAccessor >= 0) {
        std::string uvError;
        if (!ctx.readFloats(uvAccessor, 2, uvs, uvError)) uvs.clear();
      }

      Mesh mesh;
      mesh.name = gltfMesh["name"].isString() ? gltfMesh["name"].str() : "mesh " + std::to_string(m);
      const size_t vertexCount = positions.size() / 3;
      mesh.vertices.resize(vertexCount);
      for (size_t v = 0; v < vertexCount; v++) {
        Vertex& vertex = mesh.vertices[v];
        vertex.position = {positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]};
        vertex.normal = (v * 3 + 2 < normals.size()) ? Vec3{normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]}
                                                     : Vec3{0, 1, 0};
        vertex.uv = (v * 2 + 1 < uvs.size()) ? Vec2{uvs[v * 2], uvs[v * 2 + 1]} : Vec2{0, 0};
      }
      const int indexAccessor = primitive["indices"].integer(-1);
      if (indexAccessor >= 0) {
        std::string indexError;
        if (!ctx.readIndices(indexAccessor, mesh.indices, indexError)) {
          result.warnings.push_back("mesh " + std::to_string(m) + ": " + indexError);
          continue;
        }
      } else {
        mesh.indices.resize(vertexCount);
        for (size_t v = 0; v < vertexCount; v++) mesh.indices[v] = static_cast<uint32_t>(v);
      }
      if (normals.empty()) computeNormals(mesh);
      mesh.recomputeBounds();
      result.triangles += mesh.triangleCount();
      const int materialIndex = primitive["material"].integer(-1);
      const int astraMaterial =
          materialIndex >= 0 && materialIndex < static_cast<int>(materialMap.size()) ? materialMap[static_cast<size_t>(materialIndex)] : -1;
      const int meshIndex = result.scene.addMesh(std::move(mesh));
      meshPrimitives[m].push_back({meshIndex, astraMaterial});
      result.meshes++;
    }
  }

  // --- Nodes ---------------------------------------------------------------
  const JsonValue& nodes = root["nodes"];
  std::vector<int> parentOf(nodes.size(), -1);
  for (size_t i = 0; i < nodes.size(); i++) {
    const JsonValue& children = nodes.at(i)["children"];
    for (size_t c = 0; c < children.size(); c++) {
      const int child = children.at(c).integer(-1);
      if (child >= 0 && child < static_cast<int>(nodes.size())) parentOf[static_cast<size_t>(child)] = static_cast<int>(i);
    }
  }

  const auto& meshPrimitiveList = meshPrimitives;

  std::vector<bool> visited(nodes.size(), false);
  std::function<void(int, Node&)> build = [&](int nodeIndex, Node& target) {
    if (nodeIndex < 0 || nodeIndex >= static_cast<int>(nodes.size()) || visited[static_cast<size_t>(nodeIndex)]) return;
    visited[static_cast<size_t>(nodeIndex)] = true;
    const JsonValue& source = nodes.at(static_cast<size_t>(nodeIndex));
    target.name = source["name"].isString() ? source["name"].str() : "node " + std::to_string(nodeIndex);
    Transform transform;
    if (source["matrix"].isArray()) {
      decompose(nodeLocalMatrix(source), transform);
    } else {
      transform.position = readVec3(source["translation"], Vec3{0, 0, 0});
      transform.scale = readVec3(source["scale"], Vec3{1, 1, 1});
      const JsonValue& rotation = source["rotation"];
      if (rotation.isArray() && rotation.size() == 4) {
        transform.rotation = Quat(static_cast<float>(rotation.at(0).num(0)), static_cast<float>(rotation.at(1).num(0)),
                                  static_cast<float>(rotation.at(2).num(0)), static_cast<float>(rotation.at(3).num(1)));
      }
    }
    target.transform = transform;
    const int meshIndex = source["mesh"].integer(-1);
    if (meshIndex >= 0 && meshIndex < static_cast<int>(meshPrimitiveList.size())) {
      const auto& primitives = meshPrimitiveList[static_cast<size_t>(meshIndex)];
      if (primitives.size() == 1) {
        target.mesh = primitives[0].first;
        target.material = primitives[0].second >= 0 ? primitives[0].second : 0;
      } else {
        for (const auto& entry : primitives) {
          Node child;
          child.name = target.name + " / primitive";
          child.mesh = entry.first;
          child.material = entry.second >= 0 ? entry.second : 0;
          target.children.push_back(child);
        }
      }
    }
    const JsonValue& children = source["children"];
    for (size_t c = 0; c < children.size(); c++) {
      const int childIndex = children.at(c).integer(-1);
      if (childIndex < 0 || childIndex >= static_cast<int>(nodes.size())) continue;
      Node child;
      build(childIndex, child);
      target.children.push_back(child);
    }
    result.nodes++;
  };

  const JsonValue& scenes = root["scenes"];
  const int defaultScene = root["scene"].integer(0);
  const JsonValue& sceneNodeList = scenes.at(static_cast<size_t>(defaultScene < 0 ? 0 : defaultScene))["nodes"];
  std::vector<int> roots;
  for (size_t i = 0; i < sceneNodeList.size(); i++) roots.push_back(sceneNodeList.at(i).integer(-1));
  if (roots.empty()) {
    for (size_t i = 0; i < nodes.size(); i++) {
      if (parentOf[i] < 0) roots.push_back(static_cast<int>(i));
    }
  }
  for (const int rootIndex : roots) {
    if (rootIndex < 0 || visited[static_cast<size_t>(rootIndex)]) continue;
    Node node;
    build(rootIndex, node);
    result.scene.roots.push_back(std::move(node));
  }

  // --- Animations ----------------------------------------------------------
  const JsonValue& animations = root["animations"];
  result.animations = animations.size();
  for (size_t a = 0; a < animations.size(); a++) {
    const JsonValue& source = animations.at(a);
    AnimationClip clip;
    clip.name = source["name"].isString() ? source["name"].str() : "clip " + std::to_string(a);

    struct SamplerData {
      std::vector<float> times;
      std::vector<std::array<float, 4>> values;
      bool cubic = false;
      bool ok = false;
    };
    const JsonValue& samplers = source["samplers"];
    std::vector<SamplerData> samplerData(samplers.size());
    for (size_t i = 0; i < samplers.size(); i++) {
      const JsonValue& sampler = samplers.at(i);
      const int input = sampler["input"].integer(-1);
      const int output = sampler["output"].integer(-1);
      if (input < 0 || output < 0) continue;
      SamplerData& data = samplerData[i];
      std::string readError;
      if (!ctx.readFloats(input, 1, data.times, readError)) {
        result.warnings.push_back("animation " + clip.name + ": " + readError);
        continue;
      }
      const JsonValue& outputAccessor = ctx.accessors().at(static_cast<size_t>(output));
      const int components = componentCount(outputAccessor["type"].str());
      if (components != 3 && components != 4) {
        result.warnings.push_back("animation " + clip.name + ": only VEC3/VEC4 outputs are supported");
        continue;
      }
      std::vector<float> raw;
      if (!ctx.readFloats(output, components, raw, readError)) {
        result.warnings.push_back("animation " + clip.name + ": " + readError);
        continue;
      }
      const std::string interpolation = sampler["interpolation"].isString() ? sampler["interpolation"].str() : "LINEAR";
      data.cubic = interpolation == "CUBICSPLINE";
      const size_t keyCount = data.times.size();
      const size_t stride = data.cubic ? 3 : 1;   // CUBICSPLINE stores in-tangent, value, out-tangent
      if (raw.size() < keyCount * stride * static_cast<size_t>(components)) continue;
      data.values.resize(keyCount);
      for (size_t k = 0; k < keyCount; k++) {
        const size_t base = (k * stride + (data.cubic ? 1 : 0)) * static_cast<size_t>(components);
        std::array<float, 4> value{0, 0, 0, components == 4 ? 1.0f : 0.0f};
        for (int c = 0; c < components; c++) value[static_cast<size_t>(c)] = raw[base + static_cast<size_t>(c)];
        if (components == 3) value[3] = 0.0f;
        data.values[k] = value;
      }
      data.ok = true;
      if (!data.times.empty()) clip.duration = std::max(clip.duration, data.times.back());
    }

    const JsonValue& channels = source["channels"];
    for (size_t c = 0; c < channels.size(); c++) {
      const JsonValue& channel = channels.at(c);
      const int samplerIndex = channel["sampler"].integer(-1);
      if (samplerIndex < 0 || samplerIndex >= static_cast<int>(samplerData.size())) continue;
      const SamplerData& data = samplerData[static_cast<size_t>(samplerIndex)];
      if (!data.ok || data.values.size() < 2) continue;
      const JsonValue& target = channel["target"];
      const int nodeIndex = target["node"].integer(-1);
      if (nodeIndex < 0 || nodeIndex >= static_cast<int>(nodes.size())) continue;
      const std::string path = target["path"].isString() ? target["path"].str() : "";
      AnimationTrack track;
      if (path == "translation") {
        track.path = AnimationPath::Translation;
      } else if (path == "rotation") {
        track.path = AnimationPath::Rotation;
      } else if (path == "scale") {
        track.path = AnimationPath::Scale;
      } else {
        continue;  // weights (morph targets) are not supported yet
      }
      const JsonValue& nodeSource = nodes.at(static_cast<size_t>(nodeIndex));
      // build() names unnamed nodes "node <index>"; mirror that so sampling resolves them.
      track.targetName = nodeSource["name"].isString() ? nodeSource["name"].str() : "node " + std::to_string(nodeIndex);
      track.cubic = data.cubic;
      track.times = data.times;
      track.values = data.values;
      clip.tracks.push_back(std::move(track));
    }

    if (!clip.tracks.empty()) result.clips.push_back(std::move(clip));
  }
  if (result.animations > 0) {
    size_t trackTotal = 0;
    for (const AnimationClip& clip : result.clips) trackTotal += clip.tracks.size();
    if (trackTotal == 0) {
      result.warnings.push_back("glTF animations were found but no playable translation/rotation/scale tracks");
    } else {
      result.warnings.push_back("glTF animation: " + std::to_string(result.clips.size()) + " clip(s), " +
                                std::to_string(trackTotal) +
                                " track(s) — sampled into node transforms (no skinning/morph targets yet)");
    }
  }
  if (result.scene.roots.empty()) {
    result.error = "glTF contains no renderable nodes";
    return result;
  }
  result.ok = true;
  return result;
}

}  // namespace astra
