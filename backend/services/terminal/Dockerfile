# syntax=docker/dockerfile:1.7
# NexPulse universal development sandbox.
#
# The base image and every downloaded toolchain are pinned. Debian packages are
# resolved from bookworm; rebuilds should use `docker build --pull` so the
# package set is reproducible from the pinned base release.
FROM node:22.24.0-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070

ARG DEBIAN_FRONTEND=noninteractive
ARG APT_MIRROR=deb.debian.org
ARG TARGETARCH
ARG GO_VERSION=1.23.4
ARG RUST_VERSION=1.83.0
ARG GRADLE_VERSION=8.11.1
ARG COMPOSER_VERSION=2.8.3
ARG TYPESCRIPT_VERSION=5.7.2
ARG YARN_VERSION=1.22.22
ARG PNPM_VERSION=9.15.0

LABEL org.opencontainers.image.title="NexPulse terminal sandbox"
LABEL org.opencontainers.image.description="Non-root multi-language development environment for NexPulse terminal sessions"
LABEL org.opencontainers.image.source="https://github.com/nexpulse/nexpulse"

ENV LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    TERM=xterm-256color \
    COLORTERM=truecolor \
    DEBIAN_FRONTEND=noninteractive

# --- Debian toolchain -------------------------------------------------------
# git, network clients, archive tools, C/C++ (gcc/g++/make/cmake/gdb), Python,
# Java, Maven, PHP, Ruby, zsh and the shared libraries required by the .NET SDK.
#
# APT_MIRROR is only a transport choice: every package still comes from the
# bookworm suites declared by the pinned base image. Slow networks can rebuild
# with --build-arg APT_MIRROR=mirrors.tuna.tsinghua.edu.cn (or another Debian
# mirror) without changing package versions.
RUN if [ "${APT_MIRROR}" != "deb.debian.org" ]; then \
      sed -i "s|http://deb.debian.org|http://${APT_MIRROR}|g" /etc/apt/sources.list.d/debian.sources 2>/dev/null || true; \
      sed -i "s|http://deb.debian.org|http://${APT_MIRROR}|g" /etc/apt/sources.list 2>/dev/null || true; \
    fi

RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    apt-get update \
    && apt-get install -y --no-install-recommends \
        bash \
        build-essential \
        ca-certificates \
        cmake \
        curl \
        gdb \
        git \
        gnupg \
        gzip \
        jq \
        less \
        libicu72 \
        lsof \
        make \
        maven \
        ninja-build \
        openssh-client \
        openjdk-17-jdk-headless \
        php-cli \
        php-curl \
        php-mbstring \
        php-xml \
        php-zip \
        pkg-config \
        procps \
        python-is-python3 \
        python3 \
        python3-dev \
        python3-pip \
        python3-pytest \
        python3-venv \
        rsync \
        ruby \
        ruby-dev \
        bundler \
        tar \
        unzip \
        wget \
        xz-utils \
        zip \
        zsh \
    && rm -rf /var/lib/apt/lists/*

# --- .NET SDK and PowerShell ------------------------------------------------
# Microsoft's package feed is used for both so the SDK and PowerShell share the
# same runtime installation.
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    wget -q https://packages.microsoft.com/config/debian/12/packages-microsoft-prod.deb -O /tmp/packages-microsoft-prod.deb \
    && dpkg -i /tmp/packages-microsoft-prod.deb \
    && rm /tmp/packages-microsoft-prod.deb \
    && apt-get update \
    && ACCEPT_EULA=Y apt-get install -y --no-install-recommends \
        dotnet-sdk-8.0 \
        powershell \
    && rm -rf /var/lib/apt/lists/*

# --- Go ---------------------------------------------------------------------
RUN curl -fsSL "https://go.dev/dl/go${GO_VERSION}.linux-${TARGETARCH}.tar.gz" -o /tmp/go.tar.gz \
    && tar -C /usr/local -xzf /tmp/go.tar.gz \
    && rm /tmp/go.tar.gz \
    && ln -sf /usr/local/go/bin/go /usr/local/bin/go \
    && ln -sf /usr/local/go/bin/gofmt /usr/local/bin/gofmt

# --- Rust -------------------------------------------------------------------
# Installed outside /workspace so the toolchain is immutable; Cargo's registry
# and build caches are redirected to the project cache at runtime.
ENV RUSTUP_HOME=/opt/rustup \
    CARGO_HOME=/opt/cargo
RUN curl -fsSL https://sh.rustup.rs -o /tmp/rustup.sh \
    && sh /tmp/rustup.sh -y --no-modify-path --profile minimal --default-toolchain "${RUST_VERSION}" \
    && rm /tmp/rustup.sh \
    && for tool in cargo rustc rustup rustfmt cargo-fmt; do ln -sf "/opt/cargo/bin/${tool}" "/usr/local/bin/${tool}"; done

# --- Gradle, Composer, TypeScript, Yarn and pnpm ----------------------------
RUN curl -fsSL "https://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip" -o /tmp/gradle.zip \
    && unzip -q /tmp/gradle.zip -d /opt \
    && ln -sf "/opt/gradle-${GRADLE_VERSION}/bin/gradle" /usr/local/bin/gradle \
    && rm /tmp/gradle.zip \
    && curl -fsSL https://getcomposer.org/installer -o /tmp/composer-setup.php \
    && php /tmp/composer-setup.php --install-dir=/usr/local/bin --filename=composer --version="${COMPOSER_VERSION}" \
    && rm /tmp/composer-setup.php \
    && npm install --global "typescript@${TYPESCRIPT_VERSION}" \
    && npm cache clean --force \
    && corepack enable \
    && mkdir -p /opt/nexpulse/corepack \
    && COREPACK_HOME=/opt/nexpulse/corepack COREPACK_ENABLE_DOWNLOAD_PROMPT=0 corepack install -g "yarn@${YARN_VERSION}" \
    && COREPACK_HOME=/opt/nexpulse/corepack COREPACK_ENABLE_DOWNLOAD_PROMPT=0 corepack install -g "pnpm@${PNPM_VERSION}"

# --- Runtime user and shell -------------------------------------------------
COPY shell/entrypoint.sh /usr/local/bin/nexpulse-shell
COPY shell/bashrc /etc/nexpulse.bashrc
COPY shell/zsh/ /etc/nexpulse/zsh/
RUN sed -i 's/\r$//' /usr/local/bin/nexpulse-shell /etc/nexpulse.bashrc /etc/nexpulse/zsh/.zshrc \
    && chmod 755 /usr/local/bin/nexpulse-shell /etc/nexpulse.bashrc \
    && chmod 644 /etc/nexpulse/zsh/.zshrc \
    && if [ -x /usr/bin/pip3 ] && [ ! -e /usr/local/bin/pip ]; then ln -s /usr/bin/pip3 /usr/local/bin/pip; fi \
    && if [ -x /usr/bin/pytest-3 ] && [ ! -e /usr/local/bin/pytest ]; then ln -s /usr/bin/pytest-3 /usr/local/bin/pytest; fi \
    && if [ -x /usr/bin/bundle3.1 ] && [ ! -e /usr/local/bin/bundle ]; then ln -s /usr/bin/bundle3.1 /usr/local/bin/bundle; fi \
    && groupadd --gid 10001 nexpulse \
    && useradd --uid 10001 --gid 10001 --home-dir /home/nexpulse --create-home --shell /bin/bash nexpulse

WORKDIR /workspace
ENV HOME=/home/nexpulse
USER 10001:10001
ENTRYPOINT ["/usr/local/bin/nexpulse-shell"]
