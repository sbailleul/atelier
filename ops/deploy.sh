#!/usr/bin/env bash
# Déploiement de chara sur le serveur (ADR 0011, docs/ops/exploitation.md, « Déploiement continu »).
#
# Prévu pour être le `command=` forcé de la clé SSH du déploiement : la CI envoie seulement un tag
# d'image (`sha-<court>`), lu dans SSH_ORIGINAL_COMMAND. Rien d'autre n'est exécuté depuis cette entrée.
#
# Réglages (variables d'environnement, valeurs par défaut sûres) :
#   CHARA_DIR       dossier du dépôt cloné (compose.prod.yaml, .env)   défaut : $HOME/chara
#   CHARA_WAIT_SECS délai d'attente de la santé des services           défaut : 240
#
# Le tag déployé est écrit dans `.deploy.env` (IMAGE_TAG), à côté de `.env` : les secrets de `.env`
# ne sont jamais lus ni modifiés par ce script. Compose reçoit les deux fichiers ; le second l'emporte.
#
# Journal : sur la sortie d'erreur uniquement, jamais d'URL `/s/<id>`, jamais le contenu brut d'une
# commande refusée, jamais les journaux des conteneurs.
set -euo pipefail
umask 077

readonly TAG_PATTERN='^sha-[0-9a-f]{7,40}$'
readonly CHARA_DIR="${CHARA_DIR:-$HOME/chara}"
readonly WAIT_SECS="${CHARA_WAIT_SECS:-240}"
readonly STATE_FILE=".deploy.env"

log() { printf '%s deploy: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() { log "$*"; exit 1; }

cd "$CHARA_DIR" 2>/dev/null || die "dossier ${CHARA_DIR} inaccessible"

# Une seule instance à la fois (le verrou est libéré à la fin du processus).
{ exec 9>.deploy.lock; } 2>/dev/null || die "verrou impossible à créer dans ${CHARA_DIR}"
flock -n 9 || die "un autre déploiement est en cours"

dc() {
  docker compose --env-file .env --env-file "$STATE_FILE" -f compose.prod.yaml "$@"
}

# --- Validation de l'entrée : un seul mot, de la forme sha-<hexadécimal minuscule> -------------
tag="${SSH_ORIGINAL_COMMAND:-}"
if ! [[ "$tag" =~ $TAG_PATTERN ]]; then
  die "tag refusé (attendu : sha-<7 à 40 caractères hexadécimaux minuscules>)"
fi

[[ -f .env ]] || die ".env introuvable dans ${CHARA_DIR}"

# --- Tag précédent : fichier d'état, sinon image du conteneur en cours -------------------------
previous=""
if [[ -f "$STATE_FILE" ]]; then
  previous="$(sed -n 's/^IMAGE_TAG=\(sha-[0-9a-f]\{7,40\}\)$/\1/p' "$STATE_FILE" | tail -n 1)"
else
  : > "$STATE_FILE"
fi
if [[ -z "$previous" ]]; then
  cid="$(dc ps -q backend 2>/dev/null | head -n 1 || true)"
  if [[ -n "$cid" ]]; then
    image="$(docker inspect --format '{{.Config.Image}}' "$cid" 2>/dev/null || true)"
    candidate="${image##*:}"
    if [[ "$candidate" =~ $TAG_PATTERN ]]; then
      previous="$candidate"
    fi
  fi
fi

write_tag() {
  printf 'IMAGE_TAG=%s\n' "$1" > "${STATE_FILE}.tmp" && mv "${STATE_FILE}.tmp" "$STATE_FILE"
}

up() {
  dc up -d --remove-orphans --wait --wait-timeout "$WAIT_SECS"
}

status() {
  dc ps --format 'table {{.Service}}\t{{.Status}}' >&2 || true
}

log "déploiement de ${tag} (précédent : ${previous:-inconnu})"
write_tag "$tag"

if dc pull --quiet && up; then
  status
  log "déploiement réussi : ${tag}"
  exit 0
fi

# --- Échec : retour au tag précédent ------------------------------------------------------------
log "échec du déploiement de ${tag}"
status
if [[ -z "$previous" ]]; then
  # Rien à restaurer ; le tag fautif n'est pas conservé comme référence.
  : > "$STATE_FILE"
  die "aucun tag précédent connu : retour arrière impossible, intervention manuelle nécessaire"
fi
log "retour au tag ${previous}"
write_tag "$previous"
if up; then
  status
  die "retour arrière effectué (${previous}) ; le déploiement de ${tag} a échoué"
fi
status
die "retour arrière en échec : intervention manuelle nécessaire"
