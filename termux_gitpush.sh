#!/data/data/com.termux/files/usr/bin/bash
# Valkémon - envia o projeto para o GitHub pelo Termux.
# Uso:  bash termux_gitpush.sh /sdcard/Download/valkemon_v01_tela_inicial.zip "v0.1 tela inicial"
set -e

REPO_URL="https://github.com/fabricior97/Valk-mon.git"
DIR="$HOME/Valk-mon"
ZIP="${1:-/sdcard/Download/valkemon_v01_tela_inicial.zip}"
MSG="${2:-Atualizacao do Valkemon}"

pkg install -y git unzip >/dev/null 2>&1 || true

[ -d "$ZIP" ] && { echo "Informe o arquivo .zip"; exit 1; }
[ -f "$ZIP" ] || { echo "Zip nao encontrado: $ZIP (rode termux-setup-storage na 1a vez)"; exit 1; }

if [ ! -d "$DIR/.git" ]; then
  git clone "$REPO_URL" "$DIR"
fi
cd "$DIR"

# descompacta por cima (o zip ja vem com a estrutura do projeto na raiz)
unzip -o "$ZIP" -d "$DIR"

git config user.name  >/dev/null || git config user.name  "fabricior97"
git config user.email >/dev/null || git config user.email "fabricior97@users.noreply.github.com"

git add -A
git commit -m "$MSG" || echo "Nada novo para commitar."
git push -u origin HEAD

echo "Pronto! Acompanhe a compilacao do APK em:"
echo "https://github.com/fabricior97/Valk-mon/actions"
