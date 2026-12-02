# AstraForge native — dependency-free build (g++/clang, no cmake required).
CXX ?= g++
CXXFLAGS ?= -std=c++20 -O2 -Wall -Wextra -pthread
INCLUDES := -Iinclude
BUILD := build
CORE := src/scene.cpp src/render.cpp src/image.cpp src/png_decode.cpp src/json.cpp src/gltf.cpp src/gpu_d3d11.cpp src/physics.cpp src/ui.cpp src/font5x7.cpp src/launcher.cpp src/emblem_data.cpp src/script.cpp src/gameplay.cpp src/animation.cpp src/editor.cpp

.PHONY: all test render clean

all: $(BUILD)/astraforge $(BUILD)/astra_tests

$(BUILD):
	mkdir -p $(BUILD)

$(BUILD)/astraforge: $(CORE) app/main.cpp | $(BUILD)
	$(CXX) $(CXXFLAGS) $(INCLUDES) $(CORE) app/main.cpp -o $@ -pthread

$(BUILD)/astra_tests: $(CORE) tests/tests.cpp | $(BUILD)
	$(CXX) $(CXXFLAGS) $(INCLUDES) -DASTRA_TEST_ASSET_DIR='"$(CURDIR)/tests/assets"' $(CORE) tests/tests.cpp -o $@ -pthread

test: $(BUILD)/astra_tests
	./$(BUILD)/astra_tests

render: $(BUILD)/astraforge
	./$(BUILD)/astraforge --width 1600 --height 900 --out $(BUILD)/astraforge-demo.png

clean:
	rm -rf $(BUILD)
