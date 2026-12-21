# VHS tape (https://github.com/charmbracelet/vhs): `vhs launch/demo/terminal.tape` → demo.gif
Output launch/demo/demo.gif
Set FontSize 16
Set Width 1200
Set Height 720
Set Theme "Catppuccin Mocha"
Env OFA_HOME "/tmp/ofa-demo"
Env CLAUDE_CONFIG_DIR "/tmp/ofa-demo-claude"

Type "oneforall explain 'Build me a complete marketing website for my bakery'" Enter
Sleep 2.5s
Type "oneforall discover 'write playwright e2e tests for the checkout flow'" Enter
Sleep 3s
Type "oneforall scan ./evil-skill" Enter
Sleep 2.5s
Type "CLAUDECODE=1 oneforall approve ABC123" Enter
Sleep 2s
Type "oneforall audit verify" Enter
Sleep 2s
