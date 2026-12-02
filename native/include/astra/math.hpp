// AstraForge native — core math. Header-only, no dependencies.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>

namespace astra {

constexpr float kPi = 3.14159265358979323846f;
constexpr float kEpsilon = 1e-6f;

inline float radians(float degrees) { return degrees * (kPi / 180.0f); }
inline float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }
inline float lerpf(float a, float b, float t) { return a + (b - a) * t; }

struct Vec2 {
  float x = 0, y = 0;
  Vec2() = default;
  Vec2(float x_, float y_) : x(x_), y(y_) {}
};

struct Vec3 {
  float x = 0, y = 0, z = 0;
  Vec3() = default;
  Vec3(float v) : x(v), y(v), z(v) {}
  Vec3(float x_, float y_, float z_) : x(x_), y(y_), z(z_) {}

  Vec3 operator+(const Vec3& o) const { return {x + o.x, y + o.y, z + o.z}; }
  Vec3 operator-(const Vec3& o) const { return {x - o.x, y - o.y, z - o.z}; }
  Vec3 operator*(float s) const { return {x * s, y * s, z * s}; }
  Vec3 operator*(const Vec3& o) const { return {x * o.x, y * o.y, z * o.z}; }
  Vec3 operator/(float s) const { return {x / s, y / s, z / s}; }
  Vec3 operator-() const { return {-x, -y, -z}; }
  Vec3& operator+=(const Vec3& o) { x += o.x; y += o.y; z += o.z; return *this; }
  Vec3& operator*=(float s) { x *= s; y *= s; z *= s; return *this; }
  float& operator[](int i) { return (&x)[i]; }
  float operator[](int i) const { return (&x)[i]; }
};

inline float dot(const Vec3& a, const Vec3& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline Vec3 cross(const Vec3& a, const Vec3& b) {
  return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
inline float length(const Vec3& v) { return std::sqrt(dot(v, v)); }
inline Vec3 normalize(const Vec3& v) {
  const float len = length(v);
  return len > kEpsilon ? v / len : Vec3{0, 0, 0};
}
inline Vec3 lerp(const Vec3& a, const Vec3& b, float t) { return a + (b - a) * t; }
inline Vec3 minVec(const Vec3& a, const Vec3& b) { return {std::min(a.x, b.x), std::min(a.y, b.y), std::min(a.z, b.z)}; }
inline Vec3 maxVec(const Vec3& a, const Vec3& b) { return {std::max(a.x, b.x), std::max(a.y, b.y), std::max(a.z, b.z)}; }

struct Vec4 {
  float x = 0, y = 0, z = 0, w = 0;
  Vec4() = default;
  Vec4(float x_, float y_, float z_, float w_) : x(x_), y(y_), z(z_), w(w_) {}
  Vec4(const Vec3& v, float w_) : x(v.x), y(v.y), z(v.z), w(w_) {}
  Vec3 xyz() const { return {x, y, z}; }
  float& operator[](int i) { return (&x)[i]; }
  float operator[](int i) const { return (&x)[i]; }
};

// Column-major 4x4, matching glTF and OpenGL conventions.
struct Mat4 {
  float m[16] = {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1};

  static Mat4 identity() { return Mat4{}; }

  static Mat4 translate(const Vec3& t) {
    Mat4 r;
    r.m[12] = t.x; r.m[13] = t.y; r.m[14] = t.z;
    return r;
  }

  static Mat4 scale(const Vec3& s) {
    Mat4 r;
    r.m[0] = s.x; r.m[5] = s.y; r.m[10] = s.z;
    return r;
  }

  static Mat4 rotationX(float a) {
    Mat4 r; const float c = std::cos(a), s = std::sin(a);
    r.m[5] = c; r.m[6] = s; r.m[9] = -s; r.m[10] = c;
    return r;
  }
  static Mat4 rotationY(float a) {
    Mat4 r; const float c = std::cos(a), s = std::sin(a);
    r.m[0] = c; r.m[2] = -s; r.m[8] = s; r.m[10] = c;
    return r;
  }
  static Mat4 rotationZ(float a) {
    Mat4 r; const float c = std::cos(a), s = std::sin(a);
    r.m[0] = c; r.m[1] = s; r.m[4] = -s; r.m[5] = c;
    return r;
  }

  static Mat4 perspective(float fovY, float aspect, float nearZ, float farZ) {
    const float f = 1.0f / std::tan(fovY * 0.5f);
    Mat4 r;
    r.m[0] = f / aspect;
    r.m[5] = f;
    r.m[10] = (farZ + nearZ) / (nearZ - farZ);
    r.m[11] = -1.0f;
    r.m[14] = (2.0f * farZ * nearZ) / (nearZ - farZ);
    r.m[15] = 0.0f;
    return r;
  }

  static Mat4 orthographic(float l, float r_, float b, float t, float nearZ, float farZ) {
    Mat4 r;
    r.m[0] = 2.0f / (r_ - l);
    r.m[5] = 2.0f / (t - b);
    r.m[10] = -2.0f / (farZ - nearZ);
    r.m[12] = -(r_ + l) / (r_ - l);
    r.m[13] = -(t + b) / (t - b);
    r.m[14] = -(farZ + nearZ) / (farZ - nearZ);
    return r;
  }

  static Mat4 lookAt(const Vec3& eye, const Vec3& target, const Vec3& up) {
    const Vec3 f = normalize(target - eye);
    const Vec3 s = normalize(cross(f, up));
    const Vec3 u = cross(s, f);
    Mat4 r;
    r.m[0] = s.x; r.m[4] = s.y; r.m[8] = s.z;
    r.m[1] = u.x; r.m[5] = u.y; r.m[9] = u.z;
    r.m[2] = -f.x; r.m[6] = -f.y; r.m[10] = -f.z;
    r.m[12] = -dot(s, eye);
    r.m[13] = -dot(u, eye);
    r.m[14] = dot(f, eye);
    return r;
  }

  Mat4 operator*(const Mat4& o) const {
    Mat4 r;
    for (int c = 0; c < 4; c++) {
      for (int row = 0; row < 4; row++) {
        float sum = 0;
        for (int k = 0; k < 4; k++) sum += m[k * 4 + row] * o.m[c * 4 + k];
        r.m[c * 4 + row] = sum;
      }
    }
    return r;
  }

  Vec4 operator*(const Vec4& v) const {
    return {
      m[0] * v.x + m[4] * v.y + m[8] * v.z + m[12] * v.w,
      m[1] * v.x + m[5] * v.y + m[9] * v.z + m[13] * v.w,
      m[2] * v.x + m[6] * v.y + m[10] * v.z + m[14] * v.w,
      m[3] * v.x + m[7] * v.y + m[11] * v.z + m[15] * v.w,
    };
  }

  Vec3 transformPoint(const Vec3& p) const {
    const Vec4 r = (*this) * Vec4(p, 1.0f);
    return r.w != 0.0f ? Vec3{r.x / r.w, r.y / r.w, r.z / r.w} : Vec3{r.x, r.y, r.z};
  }

  Vec3 transformDirection(const Vec3& d) const {
    const Vec4 r = (*this) * Vec4(d, 0.0f);
    return {r.x, r.y, r.z};
  }

  Mat4 transposed() const {
    Mat4 r;
    for (int c = 0; c < 4; c++) for (int row = 0; row < 4; row++) r.m[c * 4 + row] = m[row * 4 + c];
    return r;
  }

  static Mat4 trs(const Vec3& t, const struct Quat& q, const Vec3& s);
};

struct Quat {
  float x = 0, y = 0, z = 0, w = 1;
  Quat() = default;
  Quat(float x_, float y_, float z_, float w_) : x(x_), y(y_), z(z_), w(w_) {}

  static Quat identity() { return {}; }

  static Quat axisAngle(const Vec3& axis, float angle) {
    const Vec3 a = normalize(axis);
    const float h = angle * 0.5f, s = std::sin(h);
    return {a.x * s, a.y * s, a.z * s, std::cos(h)};
  }

  static Quat euler(float pitch, float yaw, float roll) {
    const Quat qx = axisAngle({1, 0, 0}, pitch);
    const Quat qy = axisAngle({0, 1, 0}, yaw);
    const Quat qz = axisAngle({0, 0, 1}, roll);
    return qy * qx * qz;
  }

  Quat operator*(const Quat& o) const {
    return {
      w * o.x + x * o.w + y * o.z - z * o.y,
      w * o.y - x * o.z + y * o.w + z * o.x,
      w * o.z + x * o.y - y * o.x + z * o.w,
      w * o.w - x * o.x - y * o.y - z * o.z,
    };
  }

  Quat operator*(float s) const { return {x * s, y * s, z * s, w * s}; }
  Quat operator+(const Quat& o) const { return {x + o.x, y + o.y, z + o.z, w + o.w}; }

  float length() const { return std::sqrt(x * x + y * y + z * z + w * w); }

  Quat normalized() const {
    const float len = length();
    if (len < kEpsilon) return identity();
    return {x / len, y / len, z / len, w / len};
  }

  Vec3 rotate(const Vec3& v) const {
    const Vec3 u{x, y, z};
    const Vec3 t = cross(u, v) * 2.0f;
    return v + t * w + cross(u, t);
  }

  Mat4 toMat4() const {
    const float xx = x * x, yy = y * y, zz = z * z;
    const float xy = x * y, xz = x * z, yz = y * z;
    const float wx = w * x, wy = w * y, wz = w * z;
    Mat4 r;
    r.m[0] = 1 - 2 * (yy + zz);
    r.m[1] = 2 * (xy + wz);
    r.m[2] = 2 * (xz - wy);
    r.m[4] = 2 * (xy - wz);
    r.m[5] = 1 - 2 * (xx + zz);
    r.m[6] = 2 * (yz + wx);
    r.m[8] = 2 * (xz + wy);
    r.m[9] = 2 * (yz - wx);
    r.m[10] = 1 - 2 * (xx + yy);
    return r;
  }

  static Quat slerp(const Quat& a, const Quat& b, float t) {
    float cosTheta = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
    Quat end = b;
    if (cosTheta < 0.0f) {
      cosTheta = -cosTheta;
      end = {-b.x, -b.y, -b.z, -b.w};
    }
    if (cosTheta > 0.9995f) {
      return Quat{lerpf(a.x, end.x, t), lerpf(a.y, end.y, t), lerpf(a.z, end.z, t), lerpf(a.w, end.w, t)}
          .normalized();
    }
    const float theta = std::acos(cosTheta);
    const float sinTheta = std::sin(theta);
    const float s0 = std::sin((1.0f - t) * theta) / sinTheta;
    const float s1 = std::sin(t * theta) / sinTheta;
    return Quat{a.x * s0 + end.x * s1, a.y * s0 + end.y * s1, a.z * s0 + end.z * s1, a.w * s0 + end.w * s1};
  }
};

inline Mat4 Mat4::trs(const Vec3& t, const Quat& q, const Vec3& s) {
  return translate(t) * q.toMat4() * scale(s);
}

struct Transform {
  Vec3 position{0, 0, 0};
  Quat rotation{};
  Vec3 scale{1, 1, 1};

  Mat4 matrix() const { return Mat4::trs(position, rotation, scale); }
};

struct AABB {
  Vec3 min{std::numeric_limits<float>::infinity(), std::numeric_limits<float>::infinity(), std::numeric_limits<float>::infinity()};
  Vec3 max{-std::numeric_limits<float>::infinity(), -std::numeric_limits<float>::infinity(), -std::numeric_limits<float>::infinity()};

  void expand(const Vec3& p) {
    min = minVec(min, p);
    max = maxVec(max, p);
  }

  bool empty() const { return min.x > max.x; }

  Vec3 center() const { return empty() ? Vec3{} : (min + max) * 0.5f; }
  Vec3 size() const { return empty() ? Vec3{} : max - min; }

  void expand(const AABB& b) {
    if (b.empty()) return;
    expand(b.min);
    expand(b.max);
  }

  AABB transformed(const Mat4& m) const {
    AABB out;
    if (empty()) return out;
    for (int i = 0; i < 8; i++) {
      const Vec3 corner{(i & 1) ? max.x : min.x, (i & 2) ? max.y : min.y, (i & 4) ? max.z : min.z};
      out.expand(m.transformPoint(corner));
    }
    return out;
  }
};

// Ray/box intersection (slab method). Returns entry distance or -1.
inline float intersectRayAABB(const Vec3& origin, const Vec3& dir, const AABB& box) {
  float tmin = 0.0f, tmax = std::numeric_limits<float>::infinity();
  for (int i = 0; i < 3; i++) {
    const float d = dir[i];
    if (std::fabs(d) < kEpsilon) {
      if (origin[i] < box.min[i] || origin[i] > box.max[i]) return -1.0f;
      continue;
    }
    const float inv = 1.0f / d;
    float t1 = (box.min[i] - origin[i]) * inv;
    float t2 = (box.max[i] - origin[i]) * inv;
    if (t1 > t2) std::swap(t1, t2);
    tmin = std::max(tmin, t1);
    tmax = std::min(tmax, t2);
    if (tmin > tmax) return -1.0f;
  }
  return tmin;
}

}  // namespace astra
