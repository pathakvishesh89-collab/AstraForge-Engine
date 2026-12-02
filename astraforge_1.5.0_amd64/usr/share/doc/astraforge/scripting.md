# AstraScript

AstraScript is the gameplay language that ships **inside** the AstraForge native engine. It is not a
plan or a mock-up: the engine contains a complete lexer, parser and tree-walking interpreter
(`native/src/script.cpp`), the `update(dt)` entry point is driven by the real frame loop, and the scripts
it runs manipulate the real scene graph (`native/src/gameplay.cpp`). The tests execute scripts
(happy paths, syntax errors, runtime errors, budgets) on every push, and CI renders frames after running
a script.

```
samples/orbit.astra  →  astraforge --script samples/orbit.astra --seconds 3 --out frame.png
samples/bounce.astra →  astraforge --script samples/bounce.astra --seconds 2 --out bounce.png
```

---

## Quick start

Create a project (`astraforge --new-project "MY WORLD" --template scene-3d` or from the launcher). It
contains `scripts/main.astra`:

```
let spin = 0;
let bob = 0;

fn update(dt) {
  spin = spin + dt * 0.9;
  bob = bob + dt * 2.2;
  set_position("Hero Sphere", 0, 1.05 + sin(bob) * 0.3, 0);
  set_rotation_y("Crates", spin);
  set_scale("Energy Core", 1 + sin(bob * 1.3) * 0.15);
}
```

Run it without opening a window:

```bash
./astraforge --template scene-3d --script scripts/main.astra --seconds 3 --out frame.png
```

Open it in the engine shell (the launcher does this for you when it finds `scripts/main.astra`, and the
shell ticks the script at ~60 Hz while you orbit the camera):

```
astraforge_shell.exe --template scene-3d --script scripts\main.astra
```

---

## The language

AstraScript is deliberately small. Everything below is implemented; anything not listed here does not
exist (yet).

### Values

| Type | Literals | Notes |
| --- | --- | --- |
| Number | `1`, `2.5`, `-3`, `1e-3` | Double precision. Booleans are numbers: `0` is false, everything else true. |
| String | `"hello"` | No escapes (`\n` stays a backslash and an `n`); `+` concatenates. |
| Nil | (no literal) | The result of a function without `return`, or of a builtin that returns nothing. |

### Declarations and statements

```
let name = expression;     // variable (lexically scoped, initialiser required)
name = expression;         // assignment (walks outward to the nearest scope that has it)
fn name(a, b) { ... }      // function declaration, may call itself or later functions
if (cond) { ... } else if (cond) { ... } else { ... }
while (cond) { ... }
return expression;         // return; is also allowed
{ ... }                    // a bare block introduces a scope
// line comment
/* block comment */
```

`fn` declarations live in the script's global table; `let` at file scope creates a global, `let` inside a
function/block creates a local that disappears when the block ends. Recursion works (`fib` in the tests).

### Operators (loosest → tightest)

| Level | Operators | Notes |
| --- | --- | --- |
| 1 | `or` | Short-circuits, returns a number |
| 2 | `and` | Short-circuits, returns a number |
| 3 | `==` `!=` | Numbers compare numerically, strings compare by content |
| 4 | `<` `<=` `>` `>=` | Numbers only |
| 5 | `+` `-` | `+` concatenates when either side is a string |
| 6 | `*` `/` `%` | Division by zero is a runtime error, not infinity; `%` is a floating-point remainder (`fmod`) |
| 7 | unary `-`, `not` | |
| 8 | `f(...)`, `( ... )` | Call and grouping |

There is no `++`/`--`, no assignment operators (`+=`), no array indexing and no member access yet.

### Builtins

Math: `sin`, `cos`, `sqrt`, `abs`, `floor`, `round`, `pow(a, b)`, `min(a, b)`, `max(a, b)`,
`clamp(v, lo, hi)`, `random()` (0…1).

Output: `print(value)` — number or string, one line.

Globals written by the host every frame: `dt` (seconds since the previous frame), `time` (seconds since
the script started), `frame` (integer frame counter).

Scene bindings (node lookup is by node **name**, anywhere in the hierarchy):

| Call | Effect |
| --- | --- |
| `set_position(name, x, y, z)` | Set the node's local position |
| `move(name, dx, dy, dz)` | Add to the node's local position |
| `get_position(name)` | The node's **y** coordinate (see limits) |
| `set_rotation_y(name, radians)` | Replace the node's rotation with a yaw around the world Y axis |
| `set_scale(name, s)` | Uniform scale |
| `node_count()` | Node count in the current scene |

Unknown node names are runtime errors with the name in the message, not silent no-ops.

---

## How it runs

```
frame loop (shell timer ~60 Hz, or --seconds at 60 Hz in the CLI)
   ├── dt = clamp(real elapsed, 0, 0.1)
   ├── dt/time/frame globals updated
   ├── script update(dt) executed by the interpreter
   ├── node transforms changed by the bindings
   └── renderer draws the scene (CPU rasteriser or D3D11)
```

* **One script per project** (`scripts/main.astra`), compiled when the project opens.
* **Errors are contained:** an uncaught runtime error stops the script and shows the message
  (`line 12: unknown node 'Ghost'`); the shell keeps rendering and the process never crashes.
* **A bad script cannot hang the engine:** the interpreter counts evaluation steps per call and throws a
  *step budget exceeded* error (default 500,000 evaluation steps per call; `setStepBudget()` raises it)
  and stops recursion past 200 nested frames.
* The CLI exits with code `7` and a readable message for script errors, which is what CI asserts.

---

## Embedding it in C++

The same VM is a normal library type, so host code can bind its own functions and globals:

```cpp
#include "astra/gameplay.hpp"

GameplayRuntime runtime;         // ScriptEngine + scene bindings
runtime.scene = &scene;          // any Scene* — bindings resolve node names in it

std::string error;
if (!runtime.loadFile("scripts/main.astra", &error)) {
  std::fprintf(stderr, "%s\n", error.c_str());   // compile error, with a line number
  return 1;
}
while (running) {
  if (!runtime.tick(1.0f / 60.0f)) {             // update(dt) + globals
    std::fprintf(stderr, "%s\n", runtime.lastError.c_str());
    break;
  }
  renderScene(scene, camera, framebuffer);
}
```

Lower-level pieces are public too:

```cpp
ScriptEngine engine;
engine.registerStandardLibrary();
engine.setGlobalNumber("speed", 4.5);
engine.bind("spawn_ball", [&](const std::vector<ScriptValue>& args, ScriptCallContext& context) {
  if (args.empty()) { *context.error = "spawn_ball(x)"; return ScriptValue{}; }
  spawn(args[0].number);
  return ScriptValue::numberValue(1);
});
engine.load("fn update(dt) { spawn_ball(speed * dt); }", &error);
engine.call("update", {ScriptValue::numberValue(1.0 / 60.0)}, &result, &error);
```

C++ gameplay modules are still supported and documented in
[docs/native.md](native.md#scripting) — AstraScript is the fast path, C++ is the escape hatch when you
need raw engine access.

---

## Verified behaviour

`native/tests/tests.cpp` → `testScripting()` (part of the 72k-check suite, runs in CI on Linux and
Windows):

* arithmetic, precedence, string concatenation, comparisons, `and`/`or`/`not`,
* `let`/assignment scoping, `while`, `if`/`else`, recursion (`fib(12) == 144`),
* host globals visible to scripts, host functions callable from scripts,
* builtins (`clamp`, `floor`, `round`, `abs`, `min`, `max`, `sqrt`, `pow`),
* syntax errors and unterminated strings rejected with a line number,
* division by zero, undefined variables and unknown functions reported as runtime errors,
* the step budget terminating `while (1 < 2) { }`,
* `GameplayRuntime` moving/rotating/scaling real nodes, `node_count()`, unknown-node errors, and a
  missing `update()` being rejected by `validate()`.

CI additionally runs `samples/orbit.astra` and `samples/bounce.astra` and greps their output, and the
release workflow smoke-tests a script inside the Windows archive.

---

## Honest limits

* **Strings** have no escapes, no indexing, no `length()`, no formatting.
* **No arrays, no maps, no member access, no closures/lambdas, no `for` loops** (use `while`).
* **No host object model:** nodes are addressed by name through six bindings. There is no `node.rotation.x`
  or component system yet, and `get_position` only returns `y` (needed for the bounce sample).
* **No input, audio, timers or coroutines** yet; the entry point is `update(dt)` only.
* **Tree-walking, not bytecode:** fast enough for tens of nodes at 60 Hz (a scripted frame costs
  microseconds against a CPU rasteriser measured in milliseconds), but it is not in the same league as a
  compiled VM. A bytecode compiler is the next step.
* **No hot reload** in the shell yet — reopen the project after editing.
* **No sandboxing:** a script is trusted code from the same project.

Roadmap: bytecode compiler → arrays/maps and string library → `for` loops and closures → input/physics
bindings (`apply_impulse`, `axis("Horizontal")`) → hot reload → a small stdlib for game flow (state
machine, timers, tweens).
