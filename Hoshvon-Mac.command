#!/bin/bash
# Double-click to install (first run only) and open Hoshvon.
cd "$(dirname "$0")" || exit 1

NODE_VERSION="v22.24.0"
case "$(uname -m)" in
  arm64) NODE_ARCH="arm64"; NODE_SHA="3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b" ;;
  *)     NODE_ARCH="x64";   NODE_SHA="c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741" ;;
esac
NODE_NAME="node-$NODE_VERSION-darwin-$NODE_ARCH"

stop() {
  printf '\n  %s\n\n  Press Enter to close.' "$1"
  read -r
  exit 1
}

# Use the installed Node.js when it is new enough, otherwise a private copy in this folder.
if ! node scripts/check-node.cjs >/dev/null 2>&1; then
  if [ ! -x ".runtime/$NODE_NAME/bin/node" ]; then
    printf '\n  Downloading Node.js %s...\n\n' "$NODE_VERSION"
    mkdir -p .runtime
    curl -fL --retry 3 -o .runtime/node.tar.gz "https://nodejs.org/dist/$NODE_VERSION/$NODE_NAME.tar.gz" ||
      stop "Could not download Node.js. Check the internet connection and try again."
    echo "$NODE_SHA  .runtime/node.tar.gz" | shasum -a 256 -c - >/dev/null 2>&1 ||
      { rm -f .runtime/node.tar.gz; stop "The Node.js download was damaged. Run Hoshvon-Mac again."; }
    tar -xzf .runtime/node.tar.gz -C .runtime || stop "Could not unpack Node.js. Run Hoshvon-Mac again."
    rm -f .runtime/node.tar.gz
  fi
  export PATH="$PWD/.runtime/$NODE_NAME/bin:$PATH"
fi

node scripts/setup.cjs && node src/start.js ||
  stop "Something went wrong. Take a screenshot of this window and send it to Claude."
