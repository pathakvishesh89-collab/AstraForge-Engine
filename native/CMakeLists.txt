cmake_minimum_required(VERSION 3.20)
project(astraforge_native VERSION 1.5.0 LANGUAGES CXX)

find_package(Threads REQUIRED)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "" FORCE)
endif()

add_library(astra_core STATIC
  src/scene.cpp
  src/render.cpp
  src/image.cpp
  src/png_decode.cpp
  src/json.cpp
  src/gltf.cpp
  src/gpu_d3d11.cpp
  src/physics.cpp
  src/ui.cpp
  src/font5x7.cpp
  src/launcher.cpp
  src/emblem_data.cpp
  src/script.cpp
  src/gameplay.cpp
  src/animation.cpp
  src/editor.cpp
)
target_include_directories(astra_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/include)
target_link_libraries(astra_core PUBLIC Threads::Threads)

if(MSVC)
  add_compile_definitions(_CRT_SECURE_NO_WARNINGS)
  target_compile_options(astra_core PRIVATE /W4 /permissive- /EHsc)
  # Static CRT so the shipped .exe runs without the VC++ redistributable.
  set_property(TARGET astra_core PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
else()
  target_compile_options(astra_core PRIVATE -Wall -Wextra -Wpedantic)
endif()

add_executable(astraforge app/main.cpp)
target_link_libraries(astraforge PRIVATE astra_core)
if(MSVC)
  set_property(TARGET astraforge PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
endif()

add_executable(astra_tests tests/tests.cpp)
target_link_libraries(astra_tests PRIVATE astra_core)
target_compile_definitions(astra_tests PRIVATE ASTRA_TEST_ASSET_DIR="${CMAKE_CURRENT_SOURCE_DIR}/tests/assets")
if(MSVC)
  set_property(TARGET astra_tests PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
endif()

if(WIN32)
  target_compile_definitions(astra_core PUBLIC ASTRA_HAS_D3D11=1)
  target_link_libraries(astra_core PUBLIC d3d11 d3dcompiler dxgi)
  add_executable(astraforge_launcher WIN32 app/launcher_win32.cpp)
  target_link_libraries(astraforge_launcher PRIVATE astra_core)
  target_link_libraries(astraforge_launcher PRIVATE user32 gdi32 shell32 ole32)
  set_property(TARGET astraforge_launcher PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

  add_executable(astraforge_editor WIN32 app/editor_win32.cpp)
  target_link_libraries(astraforge_editor PRIVATE astra_core)
  target_link_libraries(astraforge_editor PRIVATE user32 gdi32 shell32)
  set_property(TARGET astraforge_editor PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

  add_executable(astraforge_shell WIN32 app/win32_main.cpp)
  target_link_libraries(astraforge_shell PRIVATE astra_core)
  target_link_libraries(astraforge_shell PRIVATE user32 gdi32 shell32)
  set_property(TARGET astraforge_shell PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
endif()

enable_testing()
add_test(NAME unit_tests COMMAND astra_tests)
add_test(NAME render_demo COMMAND astraforge --width 640 --height 360 --out ${CMAKE_CURRENT_BINARY_DIR}/demo-frame.png)

install(TARGETS astraforge RUNTIME DESTINATION bin)
if(WIN32)
  install(TARGETS astraforge_shell astraforge_launcher astraforge_editor RUNTIME DESTINATION bin)
endif()
