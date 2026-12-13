// The demo's longer made-up texts: test output, and what two demo sessions' terminals show. Synthetic only.

/** The API session's failing test run. */
export const PYTEST_FAILURE = `F...........
=================================== FAILURES ===================================
__________________________ test_limit_resets_per_key ___________________________

    def test_limit_resets_per_key(client):
        for _ in range(100):
            client.get("/orders", headers={"X-Api-Key": "a"})
>       assert client.get("/orders", headers={"X-Api-Key": "b"}).status_code == 200
E       assert 429 == 200

tests/test_rate_limit.py:41: AssertionError
=========================== short test summary info ============================
FAILED tests/test_rate_limit.py::test_limit_resets_per_key - assert 429 == 200
1 failed, 213 passed in 3.84s`;

/** The Codex session's failing test run. */
export const CSV_FAILURE = `..F
FAILED tests/test_orders.py::test_csv_export_empty - KeyError: 'total'
1 failed, 2 passed in 0.41s`;

/** What the waiting docs-site session's terminal shows: the permission prompt for its last command. */
export const DEMO_QUESTION = `⏺ Bash(npx deploy --preview)
  ⎿  Waiting…

────────────────────────────────────────────────────────────────────────────────
 Bash command

   npx deploy --preview
   Deploy a preview of the docs site

 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and don't ask again for npx deploy commands in this project
   3. No

 Esc to cancel · Tab to amend
`;

/** What the Codex session's terminal shows: its input box and footer. */
export const CODEX_SCREEN = "• Ready.\n\n› Ask Codex to do anything\n\n  gpt-5-codex · ~/terminall-demo/acme-api · demo\n";
