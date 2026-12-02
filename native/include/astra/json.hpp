// AstraForge native — minimal JSON parser (glTF/scene files).
#pragma once

#include <cstdint>
#include <cstdlib>
#include <map>
#include <string>
#include <vector>

namespace astra {

struct JsonValue {
  enum class Type { Null, Bool, Number, String, Array, Object };

  Type type = Type::Null;
  bool boolean = false;
  double number = 0.0;
  std::string string;
  std::vector<JsonValue> array;
  std::map<std::string, JsonValue> object;

  bool isNull() const { return type == Type::Null; }
  bool isNumber() const { return type == Type::Number; }
  bool isString() const { return type == Type::String; }
  bool isArray() const { return type == Type::Array; }
  bool isObject() const { return type == Type::Object; }
  bool isBool() const { return type == Type::Bool; }

  double num(double fallback = 0.0) const { return isNumber() ? number : fallback; }
  int integer(int fallback = 0) const { return isNumber() ? static_cast<int>(number) : fallback; }
  const std::string& str() const { return string; }

  const JsonValue& operator[](const std::string& key) const {
    static const JsonValue empty;
    const auto it = object.find(key);
    return it == object.end() ? empty : it->second;
  }

  const JsonValue& at(size_t index) const {
    static const JsonValue empty;
    return index < array.size() ? array[index] : empty;
  }

  size_t size() const { return isArray() ? array.size() : object.size(); }
};

/** Parses a JSON document. Returns false and fills `error` on malformed input. */
bool parseJson(const std::string& text, JsonValue& out, std::string* error = nullptr);

/** Decodes a base64 payload (used for glTF data URIs). */
std::vector<uint8_t> decodeBase64(const std::string& text);

}  // namespace astra
