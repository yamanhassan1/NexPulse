#!/bin/bash
# NexPulse terminal entrypoint.
#
# The container is started with the selected project workspace bind-mounted at
# /workspace. Package-manager, compiler and SDK caches live under
# /workspace/.nexpulse so they survive session restarts and are excluded from
# MongoDB file synchronization. If the workspace is not writable, caches fall
# back to /tmp for that session.
set -u

requested_shell="${1:-bash}"
cache_root="/workspace/.nexpulse"

if ! mkdir -p \
  "$cache_root/npm-cache" \
  "$cache_root/npm-global/bin" \
  "$cache_root/corepack" \
  "$cache_root/yarn-cache" \
  "$cache_root/yarn-global/bin" \
  "$cache_root/pnpm" \
  "$cache_root/pnpm-store" \
  "$cache_root/go" \
  "$cache_root/go-cache" \
  "$cache_root/go-mod" \
  "$cache_root/cargo" \
  "$cache_root/m2/repository" \
  "$cache_root/gradle" \
  "$cache_root/nuget" \
  "$cache_root/dotnet" \
  "$cache_root/pip-cache" \
  "$cache_root/python/bin" \
  "$cache_root/go/bin" \
  "$cache_root/cargo/bin" \
  "$cache_root/dotnet/tools" \
  "$cache_root/gem" \
  "$cache_root/composer" \
  "$cache_root/composer-cache" \
  "$cache_root/home-cache" \
  2>/dev/null
then
  cache_root="/tmp/nexpulse-cache"
  mkdir -p \
    "$cache_root/npm-cache" \
    "$cache_root/npm-global/bin" \
    "$cache_root/corepack" \
    "$cache_root/yarn-cache" \
    "$cache_root/yarn-global/bin" \
    "$cache_root/pnpm" \
    "$cache_root/pnpm-store" \
    "$cache_root/go" \
    "$cache_root/go-cache" \
    "$cache_root/go-mod" \
    "$cache_root/cargo" \
    "$cache_root/m2/repository" \
    "$cache_root/gradle" \
    "$cache_root/nuget" \
    "$cache_root/dotnet" \
    "$cache_root/pip-cache" \
    "$cache_root/python/bin" \
    "$cache_root/go/bin" \
    "$cache_root/cargo/bin" \
    "$cache_root/dotnet/tools" \
    "$cache_root/gem" \
    "$cache_root/composer" \
    "$cache_root/composer-cache" \
    "$cache_root/home-cache"
  printf '\033[33mProject folder is not writable. Package installs will not be saved in the project.\033[0m\n'
fi

export NEXPLUSE_CACHE_ROOT="$cache_root"
export NPM_CONFIG_CACHE="$cache_root/npm-cache"
export NPM_CONFIG_PREFIX="$cache_root/npm-global"
export COREPACK_HOME="$cache_root/corepack"
export YARN_CACHE_FOLDER="$cache_root/yarn-cache"
export npm_config_store_dir="$cache_root/pnpm-store"
export GOPATH="$cache_root/go"
export GOCACHE="$cache_root/go-cache"
export GOMODCACHE="$cache_root/go-mod"
export CARGO_HOME="$cache_root/cargo"
export RUSTUP_HOME="${RUSTUP_HOME:-/opt/rustup}"
export MAVEN_OPTS="${MAVEN_OPTS:-} -Dmaven.repo.local=$cache_root/m2/repository"
export GRADLE_USER_HOME="$cache_root/gradle"
export DOTNET_CLI_HOME="$cache_root/dotnet"
export NUGET_PACKAGES="$cache_root/nuget"
export PIP_CACHE_DIR="$cache_root/pip-cache"
export PYTHONUSERBASE="$cache_root/python"
export PIP_USER=1
export PIP_BREAK_SYSTEM_PACKAGES=1
export GOBIN="$cache_root/go/bin"
export GEM_HOME="$cache_root/gem"
export COMPOSER_HOME="$cache_root/composer"
export COMPOSER_CACHE_DIR="$cache_root/composer-cache"
export XDG_CACHE_HOME="$cache_root/home-cache"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export NPM_CONFIG_UPDATE_NOTIFIER=false
export NPM_CONFIG_FUND=false
export NPM_CONFIG_PYTHON=python3
export DOTNET_NOLOGO=1
export DOTNET_CLI_TELEMETRY_OPTOUT=1
export DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1

export PATH="$NPM_CONFIG_PREFIX/bin:$cache_root/python/bin:$GEM_HOME/bin:$cache_root/cargo/bin:$cache_root/go/bin:$cache_root/dotnet/tools:$cache_root/composer/vendor/bin:/opt/cargo/bin:/usr/local/go/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

# Keep HOME writable and small (tmpfs) while routing heavy SDK caches to the
# project cache. These links are best-effort; tools still work without them.
link_cache() {
  local target="$1" link="$2"
  mkdir -p "$target" 2>/dev/null || return 0
  if [ -L "$link" ] || [ ! -e "$link" ]; then
    ln -sfn "$target" "$link" 2>/dev/null || true
  fi
}

link_cache "$cache_root/m2" "$HOME/.m2"
link_cache "$cache_root/gradle" "$HOME/.gradle"
link_cache "$cache_root/cargo" "$HOME/.cargo"
link_cache "$cache_root/nuget" "$HOME/.nuget"
link_cache "$cache_root/dotnet" "$HOME/.dotnet"
link_cache "$cache_root/composer" "$HOME/.composer"
link_cache "$cache_root/npm-cache" "$HOME/.npm"
link_cache "$cache_root/home-cache" "$HOME/.cache"

if [ -d /opt/nexpulse/corepack ] && [ -z "$(ls -A "$COREPACK_HOME" 2>/dev/null)" ]; then
  cp -a /opt/nexpulse/corepack/. "$COREPACK_HOME"/ 2>/dev/null || true
fi

cd /workspace 2>/dev/null || true

if [ -t 1 ]; then
  printf '\033[90mNexPulse dev sandbox: node/npm/npx/yarn/pnpm/tsc, python3/pip/venv/pytest, java/javac/jshell/maven/gradle,\n'
  printf 'gcc/g++/make/cmake/gdb, go, rust/cargo, php/composer, ruby/gem/bundler, dotnet, git, jq, zip, curl, wget, ssh.\033[0m\n'
fi

case "$requested_shell" in
  bash|/bin/bash)
    exec /bin/bash --noprofile --rcfile /etc/nexpulse.bashrc -i
    ;;
  zsh|/usr/bin/zsh)
    export ZDOTDIR=/etc/nexpulse/zsh
    exec /usr/bin/zsh -i
    ;;
  sh|/bin/sh)
    exec /bin/sh -i
    ;;
  *)
    printf '\033[31mUnsupported shell: %s\033[0m\n' "$requested_shell" >&2
    exit 2
    ;;
esac
