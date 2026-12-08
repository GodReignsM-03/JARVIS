# Browser tests (run before every push)

These drive the real app in a headless browser with a simulated microphone. They catch app-breaking mistakes that the
server-side preflight cannot see (like the MK VIII listening break on Nov 30).

    node tests/ui_listening.js
    node tests/ui_conversation.js
    node tests/ui_whisper_mic.js path/to/spoken-clip.wav
    node tests/ui_longjob.js
    node tests/ui_laptopvoice.js --kill-cmd "kill <helper pid>"   (needs the laptop helper running)

Each must end with `errors: none` and the expected `sent to brain` list.
