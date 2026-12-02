// AstraForge native — AstraScript: a small, real scripting language for gameplay.
//
// Lexer -> parser -> AST -> tree-walking interpreter with lexical scoping, functions,
// if/while/return, numbers/strings/bools, native host bindings and an execution budget.
// The engine uses it to drive scenes at runtime (see `--script` and the shell).
//
// This is deliberately a real interpreter, not a stub: syntax errors, runtime errors and
// line numbers are reported, and the test suite runs scripts end to end.
#pragma once

#include <functional>
#include <memory>
#include <string>
#include <vector>

namespace astra {

enum class ScriptType { Nil, Number, Bool, String };

struct ScriptValue {
  ScriptType type = ScriptType::Nil;
  double number = 0.0;
  bool boolean = false;
  std::string text;

  static ScriptValue numberValue(double value);
  static ScriptValue boolValue(bool value);
  static ScriptValue stringValue(std::string value);

  bool truthy() const;
  std::string toString() const;
  double asNumber() const;
};

struct ScriptCallContext {
  std::string* error = nullptr;
  int line = 0;
};

using ScriptNative = std::function<ScriptValue(const std::vector<ScriptValue>&, ScriptCallContext&)>;

class ScriptEngine {
 public:
  ScriptEngine();
  ~ScriptEngine();
  ScriptEngine(ScriptEngine&&) noexcept;
  ScriptEngine& operator=(ScriptEngine&&) noexcept;
  ScriptEngine(const ScriptEngine&) = delete;
  ScriptEngine& operator=(const ScriptEngine&) = delete;

  /** Compiles `source`. Returns false and fills `error` ("line N: message") on failure. */
  bool load(const std::string& source, std::string* error);

  /** Calls a script function. Returns false (and fills `error`) on runtime errors. */
  bool call(const std::string& function, const std::vector<ScriptValue>& args, ScriptValue* result,
            std::string* error);

  bool hasFunction(const std::string& function) const;

  void setGlobal(const std::string& name, ScriptValue value);
  void setGlobalNumber(const std::string& name, double value) { setGlobal(name, ScriptValue::numberValue(value)); }
  void setGlobalString(const std::string& name, const std::string& value) {
    setGlobal(name, ScriptValue::stringValue(value));
  }

  /** Registers a native function callable from scripts. */
  void bind(const std::string& name, ScriptNative function);

  /** Maximum interpreter steps per `call` (guards against runaway scripts). */
  void setStepBudget(long long budget);

  /** Redirects `print()` output (the editor console uses this; default is stdout). */
  void setOutput(std::function<void(const std::string&)> output);

  /** Built-in maths / print helpers, available in every script. */
  void registerStandardLibrary();

  /** Names of every function declared in the script (for tooling and tests). */
  std::vector<std::string> functionNames() const;

 private:
  struct Impl;
  std::unique_ptr<Impl> impl_;
};

}  // namespace astra
