# AstraForge native — dependency-free build (g++/clang, no cmake required).
CXX ?= g++
CXXFLAGS ?= -std=c++20 -O2 -Wall -Wextra
INCLUDES := -Iinclude
BUILD := build
CORE := src/scene.cpp src/render.cpp src/image.cpp

.PHONY: all test render clean

all: $(BUILD)/astraforge $(BUILD)/astra_tests

$(BUILD):
	mkdir -p $(BUILD)

$(BUILD)/astraforge: $(CORE) app/main.cpp | $(BUILD)
	$(CXX) $(CXXFLAGS) $(INCLUDES) $(CORE) app/main.cpp -o $@

$(BUILD)/astra_tests: $(CORE) tests/tests.cpp | $(BUILD)
	$(CXX) $(CXXFLAGS) $(INCLUDES) $(CORE) tests/tests.cpp -o $@

test: $(BUILD)/astra_tests
	./$(BUILD)/astra_tests

render: $(BUILD)/astraforge
	./$(BUILD)/astraforge --width 1600 --height 900 --out $(BUILD)/astraforge-demo.png

clean:
	rm -rf $(BUILD)
