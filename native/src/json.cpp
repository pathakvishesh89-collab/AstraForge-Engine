#include "astra/json.hpp"

#include <cctype>
#include <cmath>
#include <cstring>

namespace astra {
namespace {

struct Parser {
  const std::string& text;
  size_t pos = 0;
  std::string error;

  explicit Parser(const std::string& source) : text(source) {}

  void skipWhitespace() {
    while (pos < text.size() && (text[pos] == ' ' || text[pos] == '\t' || text[pos] == '\n' || text[pos] == '\r')) {
      pos++;
    }
  }

  bool fail(const char* message) {
    if (error.empty()) {
      error = std::string(message) + " at byte " + std::to_string(pos);
    }
    return false;
  }

  bool parseValue(JsonValue& out, int depth = 0) {
    if (depth > 200) return fail("nesting too deep");
    skipWhitespace();
    if (pos >= text.size()) return fail("unexpected end of input");
    const char c = text[pos];
    if (c == '{') return parseObject(out, depth);
    if (c == '[') return parseArray(out, depth);
    if (c == '"') {
      out.type = JsonValue::Type::String;
      return parseString(out.string);
    }
    if (c == 't' || c == 'f') return parseBool(out);
    if (c == 'n') return parseNull(out);
    return parseNumber(out);
  }

  bool parseObject(JsonValue& out, int depth) {
    out.type = JsonValue::Type::Object;
    pos++;  // '{'
    skipWhitespace();
    if (pos < text.size() && text[pos] == '}') {
      pos++;
      return true;
    }
    while (true) {
      skipWhitespace();
      if (pos >= text.size() || text[pos] != '"') return fail("expected object key");
      std::string key;
      if (!parseString(key)) return false;
      skipWhitespace();
      if (pos >= text.size() || text[pos] != ':') return fail("expected ':'");
      pos++;
      JsonValue value;
      if (!parseValue(value, depth + 1)) return false;
      out.object[key] = std::move(value);
      skipWhitespace();
      if (pos < text.size() && text[pos] == ',') {
        pos++;
        continue;
      }
      if (pos < text.size() && text[pos] == '}') {
        pos++;
        return true;
      }
      return fail("expected ',' or '}'");
    }
  }

  bool parseArray(JsonValue& out, int depth) {
    out.type = JsonValue::Type::Array;
    pos++;  // '['
    skipWhitespace();
    if (pos < text.size() && text[pos] == ']') {
      pos++;
      return true;
    }
    while (true) {
      JsonValue value;
      if (!parseValue(value, depth + 1)) return false;
      out.array.push_back(std::move(value));
      skipWhitespace();
      if (pos < text.size() && text[pos] == ',') {
        pos++;
        continue;
      }
      if (pos < text.size() && text[pos] == ']') {
        pos++;
        return true;
      }
      return fail("expected ',' or ']'");
    }
  }

  bool parseString(std::string& out) {
    pos++;  // opening quote
    out.clear();
    while (pos < text.size()) {
      const char c = text[pos++];
      if (c == '"') return true;
      if (c != '\\') {
        out.push_back(c);
        continue;
      }
      if (pos >= text.size()) return fail("unterminated escape");
      const char escape = text[pos++];
      switch (escape) {
        case '"': out.push_back('"'); break;
        case '\\': out.push_back('\\'); break;
        case '/': out.push_back('/'); break;
        case 'b': out.push_back('\b'); break;
        case 'f': out.push_back('\f'); break;
        case 'n': out.push_back('\n'); break;
        case 'r': out.push_back('\r'); break;
        case 't': out.push_back('\t'); break;
        case 'u': {
          if (pos + 4 > text.size()) return fail("truncated \\u escape");
          unsigned code = 0;
          for (int i = 0; i < 4; i++) {
            const char h = text[pos++];
            code <<= 4;
            if (h >= '0' && h <= '9') code |= static_cast<unsigned>(h - '0');
            else if (h >= 'a' && h <= 'f') code |= static_cast<unsigned>(h - 'a' + 10);
            else if (h >= 'A' && h <= 'F') code |= static_cast<unsigned>(h - 'A' + 10);
            else return fail("bad \\u escape");
          }
          // UTF-8 encode (BMP only; surrogate pairs are rare in asset names).
          if (code < 0x80) {
            out.push_back(static_cast<char>(code));
          } else if (code < 0x800) {
            out.push_back(static_cast<char>(0xc0 | (code >> 6)));
            out.push_back(static_cast<char>(0x80 | (code & 0x3f)));
          } else {
            out.push_back(static_cast<char>(0xe0 | (code >> 12)));
            out.push_back(static_cast<char>(0x80 | ((code >> 6) & 0x3f)));
            out.push_back(static_cast<char>(0x80 | (code & 0x3f)));
          }
          break;
        }
        default: return fail("invalid escape");
      }
    }
    return fail("unterminated string");
  }

  bool parseBool(JsonValue& out) {
    if (text.compare(pos, 4, "true") == 0) {
      pos += 4;
      out.type = JsonValue::Type::Bool;
      out.boolean = true;
      return true;
    }
    if (text.compare(pos, 5, "false") == 0) {
      pos += 5;
      out.type = JsonValue::Type::Bool;
      out.boolean = false;
      return true;
    }
    return fail("invalid literal");
  }

  bool parseNull(JsonValue& out) {
    if (text.compare(pos, 4, "null") != 0) return fail("invalid literal");
    pos += 4;
    out.type = JsonValue::Type::Null;
    return true;
  }

  bool parseNumber(JsonValue& out) {
    const size_t start = pos;
    if (pos < text.size() && (text[pos] == '-' || text[pos] == '+')) pos++;
    while (pos < text.size() && (std::isdigit(static_cast<unsigned char>(text[pos])) || text[pos] == '.' ||
                                text[pos] == 'e' || text[pos] == 'E' || text[pos] == '+' || text[pos] == '-')) {
      pos++;
    }
    if (pos == start) return fail("invalid number");
    out.type = JsonValue::Type::Number;
    out.number = std::strtod(text.substr(start, pos - start).c_str(), nullptr);
    return true;
  }
};

}  // namespace

bool parseJson(const std::string& text, JsonValue& out, std::string* error) {
  Parser parser(text);
  if (!parser.parseValue(out)) {
    if (error) *error = parser.error;
    return false;
  }
  parser.skipWhitespace();
  if (parser.pos != text.size()) {
    if (error) *error = "trailing characters after JSON document";
    return false;
  }
  if (error) error->clear();
  return true;
}

std::vector<uint8_t> decodeBase64(const std::string& text) {
  static int table[256];
  static bool ready = false;
  if (!ready) {
    for (int i = 0; i < 256; i++) table[i] = -1;
    const char* alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for (int i = 0; i < 64; i++) table[static_cast<unsigned char>(alphabet[i])] = i;
    ready = true;
  }
  std::vector<uint8_t> out;
  out.reserve(text.size() * 3 / 4);
  int buffer = 0;
  int bits = 0;
  for (const char c : text) {
    if (c == '=' || c == '\n' || c == '\r') continue;
    const int value = table[static_cast<unsigned char>(c)];
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push_back(static_cast<uint8_t>((buffer >> bits) & 0xff));
    }
  }
  return out;
}

}  // namespace astra
