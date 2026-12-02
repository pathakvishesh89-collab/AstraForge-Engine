#include "astra/gameplay.hpp"

#include <cstdio>
#include <fstream>
#include <functional>
#include <sstream>

namespace astra {
namespace {

Node* findNode(std::vector<Node>& nodes, const std::string& name) {
  for (Node& node : nodes) {
    if (node.name == name) return &node;
    if (Node* found = findNode(node.children, name)) return found;
  }
  return nullptr;
}

ScriptValue fail(ScriptCallContext& context, const std::string& message) {
  if (context.error) *context.error = message;
  return {};
}

bool numberArg(const std::vector<ScriptValue>& args, size_t index, double& out) {
  if (index >= args.size() || args[index].type != ScriptType::Number) return false;
  out = args[index].number;
  return true;
}

}  // namespace

GameplayRuntime::GameplayRuntime() {
  engine.registerStandardLibrary();
  bindScene();
}

void GameplayRuntime::reset() {
  engine = ScriptEngine{};
  engine.registerStandardLibrary();
  bindScene();
  time = 0.0;
  frame = 0;
  updates = 0;
  lastError.clear();
}

void GameplayRuntime::bindScene() {
  engine.bind("set_position", [holder = sceneHolder](const std::vector<ScriptValue>& args, ScriptCallContext& context) {
    if (args.empty() || args[0].type != ScriptType::String) return fail(context, "set_position(name, x, y, z)");
    double x = 0, y = 0, z = 0;
    if (!numberArg(args, 1, x) || !numberArg(args, 2, y) || !numberArg(args, 3, z)) {
      return fail(context, "set_position(name, x, y, z) needs numbers");
    }
    if (!*holder) return fail(context, "no scene bound");
    Node* node = findNode((*holder)->roots, args[0].text);
    if (!node) return fail(context, "unknown node '" + args[0].text + "'");
    node->transform.position = Vec3{static_cast<float>(x), static_cast<float>(y), static_cast<float>(z)};
    return ScriptValue{};
  });

  engine.bind("get_position", [holder = sceneHolder](const std::vector<ScriptValue>& args, ScriptCallContext& context) {
    if (args.empty() || args[0].type != ScriptType::String) return fail(context, "get_position(name)");
    if (!*holder) return fail(context, "no scene bound");
    Node* node = findNode((*holder)->roots, args[0].text);
    if (!node) return fail(context, "unknown node '" + args[0].text + "'");
    // Returns the Y coordinate; use get_x/get_z for the others.
    return ScriptValue::numberValue(node->transform.position.y);
  });

  engine.bind("move", [holder = sceneHolder](const std::vector<ScriptValue>& args, ScriptCallContext& context) {
    if (args.empty() || args[0].type != ScriptType::String) return fail(context, "move(name, dx, dy, dz)");
    double dx = 0, dy = 0, dz = 0;
    if (!numberArg(args, 1, dx) || !numberArg(args, 2, dy) || !numberArg(args, 3, dz)) {
      return fail(context, "move(name, dx, dy, dz) needs numbers");
    }
    if (!*holder) return fail(context, "no scene bound");
    Node* node = findNode((*holder)->roots, args[0].text);
    if (!node) return fail(context, "unknown node '" + args[0].text + "'");
    node->transform.position = node->transform.position +
                               Vec3{static_cast<float>(dx), static_cast<float>(dy), static_cast<float>(dz)};
    return ScriptValue{};
  });

  engine.bind("set_rotation_y", [holder = sceneHolder](const std::vector<ScriptValue>& args, ScriptCallContext& context) {
    if (args.empty() || args[0].type != ScriptType::String) return fail(context, "set_rotation_y(name, radians)");
    double angle = 0;
    if (!numberArg(args, 1, angle)) return fail(context, "set_rotation_y(name, radians) needs a number");
    if (!*holder) return fail(context, "no scene bound");
    Node* node = findNode((*holder)->roots, args[0].text);
    if (!node) return fail(context, "unknown node '" + args[0].text + "'");
    node->transform.rotation = Quat::axisAngle({0, 1, 0}, static_cast<float>(angle));
    return ScriptValue{};
  });

  engine.bind("set_scale", [holder = sceneHolder](const std::vector<ScriptValue>& args, ScriptCallContext& context) {
    if (args.empty() || args[0].type != ScriptType::String) return fail(context, "set_scale(name, scale)");
    double scale = 1;
    if (!numberArg(args, 1, scale)) return fail(context, "set_scale(name, scale) needs a number");
    if (!*holder) return fail(context, "no scene bound");
    Node* node = findNode((*holder)->roots, args[0].text);
    if (!node) return fail(context, "unknown node '" + args[0].text + "'");
    node->transform.scale = Vec3{static_cast<float>(scale), static_cast<float>(scale), static_cast<float>(scale)};
    return ScriptValue{};
  });

  engine.bind("node_count", [holder = sceneHolder](const std::vector<ScriptValue>&, ScriptCallContext&) {
    if (!*holder) return ScriptValue::numberValue(0);
    size_t count = 0;
    std::function<void(const std::vector<Node>&)> walk = [&](const std::vector<Node>& nodes) {
      for (const Node& node : nodes) {
        count++;
        walk(node.children);
      }
    };
    walk((*holder)->roots);
    return ScriptValue::numberValue(static_cast<double>(count));
  });
}

bool GameplayRuntime::loadFile(const std::string& path, std::string* error) {
  std::ifstream stream(path);
  if (!stream) {
    if (error) *error = "cannot open script " + path;
    return false;
  }
  std::stringstream buffer;
  buffer << stream.rdbuf();
  return loadSource(buffer.str(), error);
}

bool GameplayRuntime::loadSource(const std::string& source, std::string* error) {
  if (!engine.load(source, error)) return false;
  engine.setGlobalNumber("dt", 0.0);
  engine.setGlobalNumber("time", 0.0);
  engine.setGlobalNumber("frame", 0.0);
  return true;
}

bool GameplayRuntime::validate(std::string* error) const {
  if (!engine.hasFunction("update")) {
    if (error) *error = "script has no update(dt) function";
    return false;
  }
  return true;
}

bool GameplayRuntime::tick(float dt) {
  time += dt;
  frame++;
  engine.setGlobalNumber("dt", dt);
  engine.setGlobalNumber("time", time);
  engine.setGlobalNumber("frame", static_cast<double>(frame));
  if (!engine.hasFunction("update")) return true;
  ScriptValue result;
  if (!engine.call("update", {ScriptValue::numberValue(dt)}, &result, &lastError)) return false;
  updates++;
  return true;
}

}  // namespace astra
