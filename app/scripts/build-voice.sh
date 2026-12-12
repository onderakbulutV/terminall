#!/bin/sh
# Builds the voice helper (native/voice/main.swift) for Apple silicon into native/voice/build/terminall-voice.
# Its Info.plist is embedded in the binary, so macOS can show why it asks when the helper runs on its own.
# Needs the Xcode command line tools (xcode-select --install).
set -eu
cd "$(dirname "$0")/../native/voice"
mkdir -p build
swiftc -O -swift-version 5 -target arm64-apple-macos12.0 \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist \
  -o build/terminall-voice main.swift
echo "Built $(pwd)/build/terminall-voice"
