#!/bin/bash
cd "$(dirname "$0")" || exit 1
chmod +x "./Deskline-Mac" 2>/dev/null || true
BIN="$(pwd)/Deskline-Mac"

offer_login() {
  local mark="$HOME/Library/Application Support/Deskline/login-asked"
  mkdir -p "$(dirname "$mark")"
  if [[ -f "$mark" ]]; then
    return
  fi
  touch "$mark"
  local choice
  choice=$(osascript -e 'button returned of (display dialog "开机后在后台运行换屏小助手？" buttons {"以后再说", "开机自启"} default button "开机自启" with title "Deskline")' || true)
  if [[ "$choice" != "开机自启" ]]; then
    return
  fi
  mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
  local plist="$HOME/Library/LaunchAgents/com.deskline.helper.plist"
  cat > "$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.deskline.helper</string>
  <key>ProgramArguments</key>
  <array>
    <string>${BIN}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${HOME}/Library/Logs/deskline-helper.log</string>
  <key>StandardErrorPath</key>
  <string>${HOME}/Library/Logs/deskline-helper.log</string>
</dict>
</plist>
EOF
  launchctl bootout "gui/$(id -u)/com.deskline.helper" >/dev/null 2>&1 || true
  launchctl bootstrap "gui/$(id -u)" "$plist" >/dev/null 2>&1 || true
}

if curl -sf --max-time 1 http://127.0.0.1:47321/health >/dev/null; then
  osascript -e 'display dialog "换屏小助手已经在后台运行。回到网页点「更换屏幕」即可。" buttons {"好"} default button 1 with title "Deskline"'
  exit 0
fi
offer_login
if curl -sf --max-time 1 http://127.0.0.1:47321/health >/dev/null; then
  osascript -e 'display dialog "换屏小助手已在后台运行。可以关掉这个窗口，回到网页再点「更换屏幕」。" buttons {"好"} default button 1 with title "Deskline"'
  exit 0
fi
mkdir -p "$HOME/Library/Logs"
nohup "$BIN" >> "$HOME/Library/Logs/deskline-helper.log" 2>&1 &
disown
sleep 0.4
osascript -e 'display dialog "换屏小助手已在后台运行。可以关掉这个窗口，回到网页再点「更换屏幕」。" buttons {"好"} default button 1 with title "Deskline"'
