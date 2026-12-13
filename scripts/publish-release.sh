#!/usr/bin/env bash
# Copy a built release from the private repo to the public distribution repo.
# Usage: scripts/publish-release.sh v0.1.0
set -euo pipefail
tag=$1
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
gh release download "$tag" -R Ubik0914/illust -D "$dir"
gh release create "$tag" -R Ubik0914/illust-releases -t "illust $tag" -n "illust $tag" "$dir"/*
