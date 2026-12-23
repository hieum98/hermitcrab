# Log: chat-sync
- C1. 29 tests. With the command switched off 28 fail; the one that passes there is a property that only looks at saved facts. Then seven mutants (quote check, assistant's words, key hiding, `--tools`, remembering what was read, keeping what was found, rejected facts), each caught by at least one test.
- C1. Test-first was not kept to the letter: most of the code was written before the tests ran for the first time. The mutants stand in for that.
- C1. Six tests were corrected before the lock: the AI names chats by number, not by the export's long id, and three made-up chats didn't hold what the test looked for.
- C2. Locked test changed: `test_r13_a_cut_message_is_reported` in `review-1` is now `test_r13_a_long_message_stays_whole`. R12 wants whole chats, so messages are no longer cut at 20,000 characters.
