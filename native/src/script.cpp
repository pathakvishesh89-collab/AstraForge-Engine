#include "astra/script.hpp"

#include <algorithm>
#include <cctype>
#include <chrono>
#include <cstdio>
#include <cmath>
#include <cstdlib>
#include <map>
#include <sstream>
#include <stdexcept>

namespace astra {
namespace {

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

struct ReturnSignal {
  ScriptValue value;
};

struct ScriptError {
  std::string message;
  int line = 0;
};

std::string formatError(const ScriptError& error) {
  return "line " + std::to_string(error.line) + ": " + error.message;
}

// ---------------------------------------------------------------------------
// Lexer
// ---------------------------------------------------------------------------

enum class TokenType {
  End,
  Number,
  String,
  Identifier,
  // keywords
  Fn,
  Let,
  If,
  Else,
  While,
  Return,
  True,
  False,
  Nil,
  And,
  Or,
  Not,
  // operators / punctuation
  Plus,
  Minus,
  Star,
  Slash,
  Percent,
  Assign,
  Equal,
  NotEqual,
  Less,
  LessEqual,
  Greater,
  GreaterEqual,
  LParen,
  RParen,
  LBrace,
  RBrace,
  Comma,
  Semicolon,
  Dot,
};

struct Token {
  TokenType type = TokenType::End;
  std::string text;
  double number = 0.0;
  int line = 1;
};

class Lexer {
 public:
  explicit Lexer(const std::string& source) : source_(source) {}

  std::vector<Token> tokenize() {
    std::vector<Token> tokens;
    while (true) {
      skipWhitespaceAndComments();
      if (position_ >= source_.size()) {
        tokens.push_back({TokenType::End, "", 0.0, line_});
        return tokens;
      }
      const char c = source_[position_];
      if (std::isdigit(static_cast<unsigned char>(c)) || (c == '.' && position_ + 1 < source_.size() &&
                                                         std::isdigit(static_cast<unsigned char>(source_[position_ + 1])))) {
        tokens.push_back(number());
        continue;
      }
      if (c == '"') {
        tokens.push_back(stringLiteral());
        continue;
      }
      if (std::isalpha(static_cast<unsigned char>(c)) || c == '_') {
        tokens.push_back(identifier());
        continue;
      }
      tokens.push_back(punctuation());
    }
  }

 private:
  void skipWhitespaceAndComments() {
    while (position_ < source_.size()) {
      const char c = source_[position_];
      if (c == '\n') {
        line_++;
        position_++;
      } else if (c == ' ' || c == '\t' || c == '\r') {
        position_++;
      } else if (c == '/' && position_ + 1 < source_.size() && source_[position_ + 1] == '/') {
        while (position_ < source_.size() && source_[position_] != '\n') position_++;
      } else {
        break;
      }
    }
  }

  Token number() {
    const size_t start = position_;
    while (position_ < source_.size() &&
           (std::isdigit(static_cast<unsigned char>(source_[position_])) || source_[position_] == '.')) {
      position_++;
    }
    const std::string text = source_.substr(start, position_ - start);
    return {TokenType::Number, text, std::strtod(text.c_str(), nullptr), line_};
  }

  Token stringLiteral() {
    const int line = line_;
    position_++;  // opening quote
    std::string value;
    while (position_ < source_.size() && source_[position_] != '"') {
      char c = source_[position_++];
      if (c == '\\' && position_ < source_.size()) {
        const char escape = source_[position_++];
        switch (escape) {
          case 'n': value.push_back('\n'); break;
          case 't': value.push_back('\t'); break;
          default: value.push_back(escape); break;
        }
        continue;
      }
      if (c == '\n') line_++;
      value.push_back(c);
    }
    if (position_ >= source_.size()) throw ScriptError{"unterminated string", line};
    position_++;  // closing quote
    return {TokenType::String, value, 0.0, line};
  }

  Token identifier() {
    const size_t start = position_;
    while (position_ < source_.size() &&
           (std::isalnum(static_cast<unsigned char>(source_[position_])) || source_[position_] == '_')) {
      position_++;
    }
    const std::string text = source_.substr(start, position_ - start);
    static const std::map<std::string, TokenType> keywords = {
        {"fn", TokenType::Fn},     {"let", TokenType::Let},     {"if", TokenType::If},     {"else", TokenType::Else},
        {"while", TokenType::While}, {"return", TokenType::Return}, {"true", TokenType::True}, {"false", TokenType::False},
        {"nil", TokenType::Nil},   {"and", TokenType::And},     {"or", TokenType::Or},     {"not", TokenType::Not},
    };
    const auto it = keywords.find(text);
    return {it == keywords.end() ? TokenType::Identifier : it->second, text, 0.0, line_};
  }

  Token punctuation() {
    const int line = line_;
    const char c = source_[position_];
    auto make = [&](TokenType type, size_t length) {
      const std::string text = source_.substr(position_, length);
      position_ += length;
      return Token{type, text, 0.0, line};
    };
    const char next = position_ + 1 < source_.size() ? source_[position_ + 1] : '\0';
    switch (c) {
      case '+': return make(TokenType::Plus, 1);
      case '-': return make(TokenType::Minus, 1);
      case '*': return make(TokenType::Star, 1);
      case '/': return make(TokenType::Slash, 1);
      case '%': return make(TokenType::Percent, 1);
      case '(': return make(TokenType::LParen, 1);
      case ')': return make(TokenType::RParen, 1);
      case '{': return make(TokenType::LBrace, 1);
      case '}': return make(TokenType::RBrace, 1);
      case ',': return make(TokenType::Comma, 1);
      case ';': return make(TokenType::Semicolon, 1);
      case '.': return make(TokenType::Dot, 1);
      case '=':
        if (next == '=') return make(TokenType::Equal, 2);
        return make(TokenType::Assign, 1);
      case '!':
        if (next == '=') return make(TokenType::NotEqual, 2);
        throw ScriptError{"unexpected '!' (use 'not')", line};
      case '<':
        if (next == '=') return make(TokenType::LessEqual, 2);
        return make(TokenType::Less, 1);
      case '>':
        if (next == '=') return make(TokenType::GreaterEqual, 2);
        return make(TokenType::Greater, 1);
      case '&':
        if (next == '&') return make(TokenType::And, 2);
        throw ScriptError{"use 'and' instead of '&&'", line};
      case '|':
        if (next == '|') return make(TokenType::Or, 2);
        throw ScriptError{"use 'or' instead of '||'", line};
      default:
        throw ScriptError{std::string("unexpected character '") + c + "'", line};
    }
  }

  const std::string& source_;
  size_t position_ = 0;
  int line_ = 1;
};

// ---------------------------------------------------------------------------
// AST
// ---------------------------------------------------------------------------

struct Expr {
  enum class Kind { Number, String, Bool, Nil, Identifier, Unary, Binary, Call };
  Kind kind = Kind::Nil;
  int line = 0;
  double number = 0.0;
  std::string text;
  bool boolean = false;
  TokenType op = TokenType::End;
  std::unique_ptr<Expr> left;
  std::unique_ptr<Expr> right;
  std::vector<std::unique_ptr<Expr>> arguments;
};

struct Stmt {
  enum class Kind { Let, Assign, If, While, Block, Return, Expression, Function };
  Kind kind = Kind::Expression;
  int line = 0;
  std::string name;
  std::unique_ptr<Expr> expression;
  std::unique_ptr<Expr> condition;
  std::unique_ptr<Stmt> thenBranch;
  std::unique_ptr<Stmt> elseBranch;
  std::vector<std::unique_ptr<Stmt>> body;
  std::vector<std::string> parameters;
};

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

class Parser {
 public:
  explicit Parser(std::vector<Token> tokens) : tokens_(std::move(tokens)) {}

  std::vector<std::unique_ptr<Stmt>> parseProgram() {
    std::vector<std::unique_ptr<Stmt>> statements;
    while (!check(TokenType::End)) {
      statements.push_back(declaration());
    }
    return statements;
  }

 private:
  const Token& peek() const { return tokens_[current_]; }
  const Token& previous() const { return tokens_[current_ - 1]; }
  bool check(TokenType type) const { return peek().type == type; }
  bool atEnd() const { return peek().type == TokenType::End; }

  const Token& advance() {
    if (!atEnd()) current_++;
    return previous();
  }

  bool match(TokenType type) {
    if (!check(type)) return false;
    advance();
    return true;
  }

  const Token& expect(TokenType type, const char* message) {
    if (!check(type)) throw ScriptError{message, peek().line};
    return advance();
  }

  std::unique_ptr<Stmt> declaration() {
    if (match(TokenType::Fn)) return functionDeclaration(previous().line);
    return statement();
  }

  std::unique_ptr<Stmt> functionDeclaration(int line) {
    const Token& name = expect(TokenType::Identifier, "expected a function name after 'fn'");
    auto function = std::make_unique<Stmt>();
    function->kind = Stmt::Kind::Function;
    function->line = line;
    function->name = name.text;
    expect(TokenType::LParen, "expected '(' after the function name");
    if (!check(TokenType::RParen)) {
      do {
        const Token& parameter = expect(TokenType::Identifier, "expected a parameter name");
        function->parameters.push_back(parameter.text);
      } while (match(TokenType::Comma));
    }
    expect(TokenType::RParen, "expected ')' after the parameters");
    auto bodyBlock = block();
    function->body = std::move(bodyBlock->body);
    return function;
  }

  std::unique_ptr<Stmt> statement() {
    if (match(TokenType::Let)) return letStatement(previous().line);
    if (match(TokenType::If)) return ifStatement(previous().line);
    if (match(TokenType::While)) return whileStatement(previous().line);
    if (match(TokenType::Return)) return returnStatement(previous().line);
    if (match(TokenType::LBrace)) {
      current_--;  // rewind so block() consumes the brace
      return block();
    }
    return expressionStatement();
  }

  std::unique_ptr<Stmt> block() {
    const int line = expect(TokenType::LBrace, "expected '{'").line;
    auto node = std::make_unique<Stmt>();
    node->kind = Stmt::Kind::Block;
    node->line = line;
    while (!check(TokenType::RBrace) && !atEnd()) {
      if (check(TokenType::Fn)) {
        advance();
        node->body.push_back(functionDeclaration(previous().line));
        continue;
      }
      node->body.push_back(declaration());
    }
    expect(TokenType::RBrace, "expected '}' to close the block");
    return node;
  }

  std::unique_ptr<Stmt> letStatement(int line) {
    const Token& name = expect(TokenType::Identifier, "expected a variable name after 'let'");
    auto node = std::make_unique<Stmt>();
    node->kind = Stmt::Kind::Let;
    node->line = line;
    node->name = name.text;
    if (match(TokenType::Assign)) node->expression = expression();
    expect(TokenType::Semicolon, "expected ';' after the declaration");
    return node;
  }

  std::unique_ptr<Stmt> ifStatement(int line) {
    auto node = std::make_unique<Stmt>();
    node->kind = Stmt::Kind::If;
    node->line = line;
    expect(TokenType::LParen, "expected '(' after 'if'");
    node->condition = expression();
    expect(TokenType::RParen, "expected ')' after the condition");
    node->thenBranch = statement();
    if (match(TokenType::Else)) node->elseBranch = statement();
    return node;
  }

  std::unique_ptr<Stmt> whileStatement(int line) {
    auto node = std::make_unique<Stmt>();
    node->kind = Stmt::Kind::While;
    node->line = line;
    expect(TokenType::LParen, "expected '(' after 'while'");
    node->condition = expression();
    expect(TokenType::RParen, "expected ')' after the condition");
    node->thenBranch = statement();
    return node;
  }

  std::unique_ptr<Stmt> returnStatement(int line) {
    auto node = std::make_unique<Stmt>();
    node->kind = Stmt::Kind::Return;
    node->line = line;
    if (!check(TokenType::Semicolon)) node->expression = expression();
    expect(TokenType::Semicolon, "expected ';' after the return value");
    return node;
  }

  std::unique_ptr<Stmt> expressionStatement() {
    const int line = peek().line;
    auto value = expression();
    // Assignment: identifier '=' expression (kept out of the expression grammar).
    if (match(TokenType::Assign)) {
      if (value->kind != Expr::Kind::Identifier) throw ScriptError{"only variables can be assigned", line};
      auto node = std::make_unique<Stmt>();
      node->kind = Stmt::Kind::Assign;
      node->line = line;
      node->name = value->text;
      node->expression = expression();
      expect(TokenType::Semicolon, "expected ';' after the assignment");
      return node;
    }
    auto node = std::make_unique<Stmt>();
    node->kind = Stmt::Kind::Expression;
    node->line = line;
    node->expression = std::move(value);
    expect(TokenType::Semicolon, "expected ';' after the expression");
    return node;
  }

  std::unique_ptr<Expr> expression() { return orExpression(); }

  std::unique_ptr<Expr> orExpression() {
    auto left = andExpression();
    while (match(TokenType::Or)) {
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Binary;
      node->op = TokenType::Or;
      node->line = previous().line;
      node->left = std::move(left);
      node->right = andExpression();
      left = std::move(node);
    }
    return left;
  }

  std::unique_ptr<Expr> andExpression() {
    auto left = equality();
    while (match(TokenType::And)) {
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Binary;
      node->op = TokenType::And;
      node->line = previous().line;
      node->left = std::move(left);
      node->right = equality();
      left = std::move(node);
    }
    return left;
  }

  std::unique_ptr<Expr> equality() {
    auto left = comparison();
    while (match(TokenType::Equal) || match(TokenType::NotEqual)) {
      const TokenType op = previous().type;
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Binary;
      node->op = op;
      node->line = previous().line;
      node->left = std::move(left);
      node->right = comparison();
      left = std::move(node);
    }
    return left;
  }

  std::unique_ptr<Expr> comparison() {
    auto left = term();
    while (match(TokenType::Less) || match(TokenType::LessEqual) || match(TokenType::Greater) ||
           match(TokenType::GreaterEqual)) {
      const TokenType op = previous().type;
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Binary;
      node->op = op;
      node->line = previous().line;
      node->left = std::move(left);
      node->right = term();
      left = std::move(node);
    }
    return left;
  }

  std::unique_ptr<Expr> term() {
    auto left = factor();
    while (match(TokenType::Plus) || match(TokenType::Minus)) {
      const TokenType op = previous().type;
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Binary;
      node->op = op;
      node->line = previous().line;
      node->left = std::move(left);
      node->right = factor();
      left = std::move(node);
    }
    return left;
  }

  std::unique_ptr<Expr> factor() {
    auto left = unary();
    while (match(TokenType::Star) || match(TokenType::Slash) || match(TokenType::Percent)) {
      const TokenType op = previous().type;
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Binary;
      node->op = op;
      node->line = previous().line;
      node->left = std::move(left);
      node->right = unary();
      left = std::move(node);
    }
    return left;
  }

  std::unique_ptr<Expr> unary() {
    if (match(TokenType::Minus) || match(TokenType::Not)) {
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Unary;
      node->op = previous().type;
      node->line = previous().line;
      node->right = unary();
      return node;
    }
    return call();
  }

  std::unique_ptr<Expr> call() {
    auto callee = primary();
    while (match(TokenType::LParen)) {
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Call;
      node->line = previous().line;
      node->left = std::move(callee);
      if (!check(TokenType::RParen)) {
        do {
          node->arguments.push_back(expression());
        } while (match(TokenType::Comma));
      }
      expect(TokenType::RParen, "expected ')' after the arguments");
      callee = std::move(node);
    }
    return callee;
  }

  std::unique_ptr<Expr> primary() {
    if (match(TokenType::Number)) {
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Number;
      node->number = previous().number;
      node->line = previous().line;
      return node;
    }
    if (match(TokenType::String)) {
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::String;
      node->text = previous().text;
      node->line = previous().line;
      return node;
    }
    if (match(TokenType::True) || match(TokenType::False)) {
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Bool;
      node->boolean = previous().type == TokenType::True;
      node->line = previous().line;
      return node;
    }
    if (match(TokenType::Nil)) {
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Nil;
      node->line = previous().line;
      return node;
    }
    if (match(TokenType::Identifier)) {
      auto node = std::make_unique<Expr>();
      node->kind = Expr::Kind::Identifier;
      node->text = previous().text;
      node->line = previous().line;
      return node;
    }
    if (match(TokenType::LParen)) {
      auto grouped = expression();
      expect(TokenType::RParen, "expected ')' after the expression");
      return grouped;
    }
    throw ScriptError{"expected an expression", peek().line};
  }

  std::vector<Token> tokens_;
  size_t current_ = 0;
};

// ---------------------------------------------------------------------------
// Interpreter
// ---------------------------------------------------------------------------

struct Function {
  const Stmt* declaration = nullptr;
  int line = 0;
};

struct Frame {
  std::map<std::string, ScriptValue> variables;
};

class Interpreter {
 public:
  explicit Interpreter(const std::vector<std::unique_ptr<Stmt>>& program) {
    frames_.push_back({});
    for (const auto& statement : program) {
      if (statement->kind == Stmt::Kind::Function) {
        functions_[statement->name] = Function{statement.get(), statement->line};
      }
    }
  }

  /** Executes top-level statements once (module initialisation). */
  void runTopLevel(const std::vector<std::unique_ptr<Stmt>>& program) {
    for (const auto& statement : program) {
      if (statement->kind == Stmt::Kind::Function) continue;
      execute(*statement);
    }
  }

  std::map<std::string, ScriptValue>& globals() { return frames_.front().variables; }
  const std::map<std::string, Function>& functions() const { return functions_; }
  std::map<std::string, ScriptNative>& natives() { return natives_; }

  void setBudget(long long steps) { budget_ = steps; }
  void resetBudget() { remaining_ = budget_; }

  ScriptValue callFunction(const std::string& name, const std::vector<ScriptValue>& arguments, int line) {
    const auto it = functions_.find(name);
    if (it == functions_.end()) throw ScriptError{"undefined function '" + name + "'", line};
    const Stmt& decl = *it->second.declaration;
    if (decl.parameters.size() != arguments.size()) {
      throw ScriptError{"'" + name + "' expects " + std::to_string(decl.parameters.size()) + " argument(s), got " +
                            std::to_string(arguments.size()),
                        line};
    }
    if (frames_.size() > 200) throw ScriptError{"call depth limit reached (recursion?)", line};
    Frame frame;
    for (size_t i = 0; i < decl.parameters.size(); i++) frame.variables[decl.parameters[i]] = arguments[i];
    frames_.push_back(std::move(frame));
    ScriptValue result;
    try {
      for (const auto& statement : decl.body) execute(*statement);
    } catch (ReturnSignal& signal) {
      result = signal.value;
    }
    frames_.pop_back();
    return result;
  }

  void execute(const Stmt& statement) {
    spend(statement.line);
    switch (statement.kind) {
      case Stmt::Kind::Let:
      case Stmt::Kind::Assign: {
        ScriptValue value = statement.expression ? evaluate(*statement.expression) : ScriptValue{};
        if (statement.kind == Stmt::Kind::Let) {
          frames_.back().variables[statement.name] = value;
        } else {
          assign(statement.name, value, statement.line);
        }
        break;
      }
      case Stmt::Kind::Expression:
        evaluate(*statement.expression);
        break;
      case Stmt::Kind::If: {
        if (evaluate(*statement.condition).truthy()) {
          execute(*statement.thenBranch);
        } else if (statement.elseBranch) {
          execute(*statement.elseBranch);
        }
        break;
      }
      case Stmt::Kind::While: {
        while (evaluate(*statement.condition).truthy()) {
          execute(*statement.thenBranch);
        }
        break;
      }
      case Stmt::Kind::Block: {
        frames_.push_back({});
        try {
          for (const auto& child : statement.body) execute(*child);
        } catch (...) {
          frames_.pop_back();
          throw;
        }
        frames_.pop_back();
        break;
      }
      case Stmt::Kind::Return: {
        ReturnSignal signal;
        if (statement.expression) signal.value = evaluate(*statement.expression);
        throw signal;
      }
      case Stmt::Kind::Function:
        break;  // declared up front
    }
  }

  ScriptValue evaluate(const Expr& expr) {
    spend(expr.line);
    switch (expr.kind) {
      case Expr::Kind::Number: return ScriptValue::numberValue(expr.number);
      case Expr::Kind::String: return ScriptValue::stringValue(expr.text);
      case Expr::Kind::Bool: return ScriptValue::boolValue(expr.boolean);
      case Expr::Kind::Nil: return ScriptValue{};
      case Expr::Kind::Identifier: {
        for (auto it = frames_.rbegin(); it != frames_.rend(); ++it) {
          const auto found = it->variables.find(expr.text);
          if (found != it->variables.end()) return found->second;
        }
        throw ScriptError{"undefined variable '" + expr.text + "'", expr.line};
      }
      case Expr::Kind::Unary: {
        const ScriptValue value = evaluate(*expr.right);
        if (expr.op == TokenType::Minus) {
          if (value.type != ScriptType::Number) throw ScriptError{"unary '-' needs a number", expr.line};
          return ScriptValue::numberValue(-value.number);
        }
        return ScriptValue::boolValue(!value.truthy());
      }
      case Expr::Kind::Binary: {
        if (expr.op == TokenType::And) {
          const ScriptValue left = evaluate(*expr.left);
          if (!left.truthy()) return ScriptValue::boolValue(false);
          return ScriptValue::boolValue(evaluate(*expr.right).truthy());
        }
        if (expr.op == TokenType::Or) {
          const ScriptValue left = evaluate(*expr.left);
          if (left.truthy()) return ScriptValue::boolValue(true);
          return ScriptValue::boolValue(evaluate(*expr.right).truthy());
        }
        const ScriptValue left = evaluate(*expr.left);
        const ScriptValue right = evaluate(*expr.right);
        return binary(expr.op, left, right, expr.line);
      }
      case Expr::Kind::Call: {
        if (expr.left->kind != Expr::Kind::Identifier) throw ScriptError{"only named functions can be called", expr.line};
        const std::string& name = expr.left->text;
        std::vector<ScriptValue> arguments;
        arguments.reserve(expr.arguments.size());
        for (const auto& argument : expr.arguments) arguments.push_back(evaluate(*argument));

        const auto native = natives_.find(name);
        if (native != natives_.end()) {
          ScriptCallContext context;
          std::string error;
          context.error = &error;
          context.line = expr.line;
          const ScriptValue result = native->second(arguments, context);
          if (!error.empty()) throw ScriptError{error, expr.line};
          if (context.error && !context.error->empty()) throw ScriptError{*context.error, expr.line};
          return result;
        }
        return callFunction(name, arguments, expr.line);
      }
    }
    return {};
  }

 private:
  void spend(int line) {
    if (--remaining_ <= 0) throw ScriptError{"execution budget exhausted (infinite loop?)", line};
  }

  void assign(const std::string& name, const ScriptValue& value, int line) {
    for (auto it = frames_.rbegin(); it != frames_.rend(); ++it) {
      const auto found = it->variables.find(name);
      if (found != it->variables.end()) {
        found->second = value;
        return;
      }
    }
    throw ScriptError{"assignment to undefined variable '" + name + "'", line};
  }

  static ScriptValue binary(TokenType op, const ScriptValue& left, const ScriptValue& right, int line) {
    if (op == TokenType::Equal) return ScriptValue::boolValue(equals(left, right));
    if (op == TokenType::NotEqual) return ScriptValue::boolValue(!equals(left, right));

    if (op == TokenType::Plus && (left.type == ScriptType::String || right.type == ScriptType::String)) {
      return ScriptValue::stringValue(left.toString() + right.toString());
    }
    if (left.type != ScriptType::Number || right.type != ScriptType::Number) {
      throw ScriptError{"arithmetic needs numbers (got " + std::string(typeName(left)) + " and " +
                            std::string(typeName(right)) + ")",
                        line};
    }
    const double a = left.number;
    const double b = right.number;
    switch (op) {
      case TokenType::Plus: return ScriptValue::numberValue(a + b);
      case TokenType::Minus: return ScriptValue::numberValue(a - b);
      case TokenType::Star: return ScriptValue::numberValue(a * b);
      case TokenType::Slash:
        if (b == 0.0) throw ScriptError{"division by zero", line};
        return ScriptValue::numberValue(a / b);
      case TokenType::Percent:
        if (b == 0.0) throw ScriptError{"division by zero", line};
        return ScriptValue::numberValue(std::fmod(a, b));
      case TokenType::Less: return ScriptValue::boolValue(a < b);
      case TokenType::LessEqual: return ScriptValue::boolValue(a <= b);
      case TokenType::Greater: return ScriptValue::boolValue(a > b);
      case TokenType::GreaterEqual: return ScriptValue::boolValue(a >= b);
      default: break;
    }
    throw ScriptError{"unsupported operator", line};
  }

  static const char* typeName(const ScriptValue& value) {
    switch (value.type) {
      case ScriptType::Number: return "number";
      case ScriptType::String: return "string";
      case ScriptType::Bool: return "bool";
      default: return "nil";
    }
  }

  static bool equals(const ScriptValue& a, const ScriptValue& b) {
    if (a.type != b.type) return false;
    switch (a.type) {
      case ScriptType::Number: return a.number == b.number;
      case ScriptType::Bool: return a.boolean == b.boolean;
      case ScriptType::String: return a.text == b.text;
      default: return true;
    }
  }

  std::vector<Frame> frames_;
  std::map<std::string, Function> functions_;
  std::map<std::string, ScriptNative> natives_;
  long long budget_ = 500000;
  long long remaining_ = 500000;
};

}  // namespace

// ---------------------------------------------------------------------------
// ScriptValue
// ---------------------------------------------------------------------------

ScriptValue ScriptValue::numberValue(double value) {
  ScriptValue result;
  result.type = ScriptType::Number;
  result.number = value;
  return result;
}

ScriptValue ScriptValue::boolValue(bool value) {
  ScriptValue result;
  result.type = ScriptType::Bool;
  result.boolean = value;
  return result;
}

ScriptValue ScriptValue::stringValue(std::string value) {
  ScriptValue result;
  result.type = ScriptType::String;
  result.text = std::move(value);
  return result;
}

bool ScriptValue::truthy() const {
  switch (type) {
    case ScriptType::Nil: return false;
    case ScriptType::Bool: return boolean;
    case ScriptType::Number: return number != 0.0;
    case ScriptType::String: return !text.empty();
  }
  return false;
}

std::string ScriptValue::toString() const {
  switch (type) {
    case ScriptType::Number: {
      std::ostringstream stream;
      if (number == std::floor(number) && std::fabs(number) < 1e15) {
        stream << static_cast<long long>(number);
      } else {
        stream << number;
      }
      return stream.str();
    }
    case ScriptType::Bool: return boolean ? "true" : "false";
    case ScriptType::String: return text;
    default: return "nil";
  }
}

double ScriptValue::asNumber() const { return type == ScriptType::Number ? number : 0.0; }

// ---------------------------------------------------------------------------
// ScriptEngine
// ---------------------------------------------------------------------------

struct ScriptEngine::Impl {
  std::function<void(const std::string&)> output;
  std::vector<std::unique_ptr<Stmt>> program;
  std::unique_ptr<Interpreter> interpreter;
  std::map<std::string, ScriptNative> pendingNatives;
  std::map<std::string, ScriptValue> pendingGlobals;
  long long budget = 500000;
};

ScriptEngine::ScriptEngine() : impl_(std::make_unique<Impl>()) {}
ScriptEngine::~ScriptEngine() = default;
ScriptEngine::ScriptEngine(ScriptEngine&&) noexcept = default;
ScriptEngine& ScriptEngine::operator=(ScriptEngine&&) noexcept = default;

bool ScriptEngine::load(const std::string& source, std::string* error) {
  impl_->interpreter.reset();
  impl_->program.clear();
  try {
    Lexer lexer(source);
    Parser parser(lexer.tokenize());
    impl_->program = parser.parseProgram();
    impl_->interpreter = std::make_unique<Interpreter>(impl_->program);
    impl_->interpreter->setBudget(impl_->budget);
    for (const auto& entry : impl_->pendingNatives) impl_->interpreter->natives()[entry.first] = entry.second;
    for (const auto& entry : impl_->pendingGlobals) impl_->interpreter->globals()[entry.first] = entry.second;
    impl_->interpreter->resetBudget();
    impl_->interpreter->runTopLevel(impl_->program);
    if (error) error->clear();
    return true;
  } catch (const ScriptError& failure) {
    if (error) *error = formatError(failure);
    return false;
  }
}

bool ScriptEngine::call(const std::string& function, const std::vector<ScriptValue>& args, ScriptValue* result,
                        std::string* error) {
  if (!impl_->interpreter) {
    if (error) *error = "no script loaded";
    return false;
  }
  try {
    impl_->interpreter->resetBudget();
    const ScriptValue value = impl_->interpreter->callFunction(function, args, 0);
    if (result) *result = value;
    if (error) error->clear();
    return true;
  } catch (const ScriptError& failure) {
    if (error) *error = formatError(failure);
    return false;
  } catch (const ReturnSignal&) {
    return true;
  }
}

bool ScriptEngine::hasFunction(const std::string& function) const {
  return impl_->interpreter && impl_->interpreter->functions().count(function) > 0;
}

void ScriptEngine::setGlobal(const std::string& name, ScriptValue value) {
  if (impl_->interpreter) {
    impl_->interpreter->globals()[name] = std::move(value);
  } else {
    impl_->pendingGlobals[name] = std::move(value);
  }
}

void ScriptEngine::bind(const std::string& name, ScriptNative function) {
  impl_->pendingNatives[name] = function;
  if (impl_->interpreter) impl_->interpreter->natives()[name] = std::move(function);
}

void ScriptEngine::setStepBudget(long long budget) {
  impl_->budget = budget;
  if (impl_->interpreter) impl_->interpreter->setBudget(budget);
}

std::vector<std::string> ScriptEngine::functionNames() const {
  std::vector<std::string> names;
  if (!impl_->interpreter) return names;
  for (const auto& entry : impl_->interpreter->functions()) names.push_back(entry.first);
  return names;
}

void ScriptEngine::setOutput(std::function<void(const std::string&)> output) { impl_->output = std::move(output); }

void ScriptEngine::registerStandardLibrary() {
  auto requireNumber = [](const std::vector<ScriptValue>& args, size_t index, const char* name) {
    if (index >= args.size() || args[index].type != ScriptType::Number) {
      throw ScriptError{std::string("'") + name + "' expects numeric arguments", 0};
    }
    return args[index].number;
  };

  bind("print", [this](const std::vector<ScriptValue>& args, ScriptCallContext&) {
    std::string line;
    for (size_t i = 0; i < args.size(); i++) {
      if (i > 0) line += " ";
      line += args[i].toString();
    }
    if (impl_->output) {
      impl_->output(line);
    } else {
      std::printf("%s\n", line.c_str());
    }
    return ScriptValue{};
  });
  bind("sin", [requireNumber](const std::vector<ScriptValue>& args, ScriptCallContext&) {
    return ScriptValue::numberValue(std::sin(requireNumber(args, 0, "sin")));
  });
  bind("cos", [requireNumber](const std::vector<ScriptValue>& args, ScriptCallContext&) {
    return ScriptValue::numberValue(std::cos(requireNumber(args, 0, "cos")));
  });
  bind("sqrt", [requireNumber](const std::vector<ScriptValue>& args, ScriptCallContext&) {
    return ScriptValue::numberValue(std::sqrt(std::max(0.0, requireNumber(args, 0, "sqrt"))));
  });
  bind("abs", [requireNumber](const std::vector<ScriptValue>& args, ScriptCallContext&) {
    return ScriptValue::numberValue(std::fabs(requireNumber(args, 0, "abs")));
  });
  bind("floor", [requireNumber](const std::vector<ScriptValue>& args, ScriptCallContext&) {
    return ScriptValue::numberValue(std::floor(requireNumber(args, 0, "floor")));
  });
  bind("round", [requireNumber](const std::vector<ScriptValue>& args, ScriptCallContext&) {
    return ScriptValue::numberValue(std::round(requireNumber(args, 0, "round")));
  });
  bind("min", [requireNumber](const std::vector<ScriptValue>& args, ScriptCallContext&) {
    return ScriptValue::numberValue(std::min(requireNumber(args, 0, "min"), requireNumber(args, 1, "min")));
  });
  bind("max", [requireNumber](const std::vector<ScriptValue>& args, ScriptCallContext&) {
    return ScriptValue::numberValue(std::max(requireNumber(args, 0, "max"), requireNumber(args, 1, "max")));
  });
  bind("clamp", [requireNumber](const std::vector<ScriptValue>& args, ScriptCallContext&) {
    const double value = requireNumber(args, 0, "clamp");
    const double low = requireNumber(args, 1, "clamp");
    const double high = requireNumber(args, 2, "clamp");
    return ScriptValue::numberValue(std::max(low, std::min(value, high)));
  });
  bind("pow", [requireNumber](const std::vector<ScriptValue>& args, ScriptCallContext&) {
    return ScriptValue::numberValue(std::pow(requireNumber(args, 0, "pow"), requireNumber(args, 1, "pow")));
  });
  bind("random", [](const std::vector<ScriptValue>&, ScriptCallContext&) {
    static unsigned int seed = 123456789u;
    seed = seed * 1664525u + 1013904223u;
    return ScriptValue::numberValue(static_cast<double>(seed >> 8) / 16777216.0);
  });
}

}  // namespace astra
