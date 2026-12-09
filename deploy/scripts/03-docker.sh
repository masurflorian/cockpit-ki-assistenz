#!/usr/bin/env bash
# Schritt 3: Docker Engine (offizielles Repo) und NVIDIA Container Toolkit (GPU für Container).
# Quellen: docs.docker.com/engine/install/ubuntu und docs.nvidia.com (Container Toolkit). Bei Fehlern dort nachsehen.
. "$(dirname "$0")/lib.sh"
need_root
need_ubuntu
. /etc/os-release

if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

if command -v nvidia-smi >/dev/null && nvidia-smi >/dev/null 2>&1; then
  if ! dpkg -s nvidia-container-toolkit >/dev/null 2>&1; then
    curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg
    curl -fsSL https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list \
      | sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' \
      > /etc/apt/sources.list.d/nvidia-container-toolkit.list
    apt-get update
    apt-get -y install nvidia-container-toolkit
  fi
  nvidia-ctk runtime configure --runtime=docker
  systemctl restart docker
  echo "GPU-Test im Container:"
  docker run --rm --gpus all ubuntu nvidia-smi || echo ">>> GPU im Container funktioniert noch nicht."
else
  echo ">>> NVIDIA-Treiber fehlt noch (Schritt 2); Container Toolkit übersprungen."
fi

# Der normale Benutzer darf Docker ohne sudo bedienen (Gruppe "docker"; wirkt nach neuer Anmeldung).
# Hinweis: Wer in dieser Gruppe ist, hat praktisch Administratorrechte auf dem Server.
if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
  usermod -aG docker "$SUDO_USER"
  echo "Benutzer $SUDO_USER ist jetzt in der Gruppe docker: einmal abmelden und neu anmelden (exit, dann ssh)."
fi

docker --version
docker compose version
