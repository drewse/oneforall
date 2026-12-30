Output casts/setup.mp4
Set Shell "cmd"
Set FontSize 25
Set Width 1600
Set Height 900
Set Padding 30
Set Theme "Catppuccin Mocha"
Set TypingSpeed 40ms
Sleep 500ms
Type "oneforall setup --host claude-code --yes"
Enter
Wait+Screen@20s /Done\./
Sleep 2500ms
Type "cls && oneforall doctor"
Enter
Wait+Screen@20s /Everything looks good/
Sleep 2500ms
