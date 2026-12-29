#!/bin/bash
# Toolchain and cluster stay local to this directory.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -sm)" == 'Darwin arm64' ]] || { echo 'Requer macOS Apple Silicon.' >&2; exit 1; }
mkdir -p .local
cd .local
download_checked() {
    if [ ! -e "$1" ]; then
        curl --retry 3 --fail --location --silent --show-error "$2" -o "$1.part"
        mv "$1.part" "$1"
    fi
    echo "$3  $1" | shasum -a 256 -c -
}
download_checked java27.tgz https://cdn.azul.com/zulu/bin/zulu27.30.201-ca-jdk27.0.1.1-macosx_aarch64.tar.gz 1d28430a13d257248856792e0131d845cbe324145971df7c9716ec2a92ac0fca
download_checked go.tgz https://dl.google.com/go/go1.27.5.darwin-arm64.tar.gz fc3e42ad253316ca380b8c79650e5949a2070035240bcba14020400eef19d2b0
download_checked postgres.jar https://repo.maven.apache.org/maven2/io/zonky/test/postgres/embedded-postgres-binaries-darwin-arm64v8/17.12.0/embedded-postgres-binaries-darwin-arm64v8-17.12.0.jar 31fcf0b329fa909e050c1bc615bdb0fd6180add1043c2612f5acd5a086449c0b
download_checked jdbc.jar https://repo.maven.apache.org/maven2/org/postgresql/postgresql/42.7.15/postgresql-42.7.15.jar 9776fca62dfc84f312d5c1aff9791f6f3cf56d518a8eca4a3a8dca7a95ef8881
mkdir -p jdk27 pg
if [ ! -x jdk27/Contents/Home/bin/java ]; then tar -xf java27.tgz -C jdk27 --strip-components 1; fi
if [ ! -x go/bin/go ]; then tar -xf go.tgz; fi
if [ ! -x pg/bin/postgres ]; then unzip -p postgres.jar '*.txz' | tar -xf - -C pg; fi
if [ ! -x env/bin/python ]; then python3 -m venv env; fi
env/bin/python -m pip install 'psycopg[binary]==3.2.9' psutil==7.0.0
cd ..
scripts/build.sh
