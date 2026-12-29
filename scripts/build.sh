#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
export PATH="$PWD/.local/jdk27/Contents/Home/bin:$PWD/.local/go/bin:$PATH"
mkdir -p .local/classes
javac -cp .local/jdbc.jar -d .local/classes java/Bench.java
(cd go && go build -mod=readonly -o ../.local/bench .)
