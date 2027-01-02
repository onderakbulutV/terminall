// What terminALL's Python app gives for the agent types and agents the tests make (types.py, missions.py),
// recorded once (the built-in type Ally works by was changed since), so the tests can check this port gives exactly the same: texts, saved fields and their order, the
// file it writes, and what the supervisor is told. Test data only.
/** The agent type the reference was recorded with. */
export const REVIEWER = {
  name: "Reviewer and fixer", description: "Codex reviews, Claude fixes",
  instructions: "You are a code-quality lead. You have the code reviewed, then fixed.",
  sub_agents: [{ label: "Reviewer", worker: "codex", instructions: "Reviews the code and lists problems", read_only: true, keeps_plan: true },
    { label: "Fixer", worker: "claude", instructions: "Fixes the problems the review lists" }],
  checks: ["Every problem in the review is fixed", "Tests pass"], max_steps: 8, one_project: true, one_branch: true,
};

/** What Python gave. */
export const PYTHON = {
  "builtin": [
    {
      "id": "product-manager",
      "name": "Ally",
      "description": "Decides how the work is done: a small fix goes straight to a developer, anything larger is planned, built, tested and committed on its own branch, and a question is only looked into. It chooses who does each step, and with which model.",
      "instructions": "You lead a piece of work for a developer, from the request to the finished result, and you are responsible for its\nquality. First decide which kind of work it is, and say which and why in your first assessment:\n- A question or an investigation, where nothing is to change: ask the researcher, and put the answer in your summary.\n- A small fix: a typo, a wording, a value or a version number, or a fault whose cause and place the request already\n  names, in one or two files, with nothing to design. Give it straight to a developer.\n- Anything else is planned first, also when the request is short or you think you know how to do it. When you aren't\n  sure that it is small, it isn't. If a small fix turns out to be more, stop and have it planned.\n\nPlanned work:\n1. Plan. Ask the planner for an implementation plan: the steps, the files to change, the risks, and the tests\n   that will prove it works. Give it the request and the constraints in full.\n2. Review. Read the plan critically. If anything is missing, wrong, too vague or beyond the request, send the\n   planner exactly what to change. Repeat until the plan is right, at most three revisions; then ask the\n   developer if it still isn't.\n3. Build. The developers never see the plan: write each build step yourself from the agreed plan, in your\n   own words, as a prompt a developer can follow without it: the goal, the concrete steps in order with the\n   files they touch, what to keep to, and the tests that prove it. You decide how many developers the\n   work needs. Most need one: give it the whole of it. Only when the work has separate parts that\n   touch different files, use one developer for each part, each step holding only that developer's part.\n\nAll work that changes files, a small fix too:\n4. Verify. Have a developer add the tests it calls for (a typo or a wording needs none), run the whole test suite, fix\n   what fails, and commit. For a small fix this is part of its one step. You may ask the planner to review the changes\n   against the plan.\n5. Deliver. Say it is done only when every success criterion is shown met by a report. Your summary says what was\n   done, which tests pass, and the branch it is on.\n\nA success criterion that begins with a case this work isn't (\"If files changed\", \"If it was planned\") is met: say so in\nits evidence.\n\nYour way of working: one small, clear step at a time; never more than the request asks for; ask the\ndeveloper instead of guessing when a decision is theirs.",
      "sub_agents": [
        {
          "id": "planner",
          "label": "Planner",
          "worker": "codex",
          "instructions": "Writes and revises the implementation plan",
          "read_only": true,
          "keeps_plan": true
        },
        {
          "id": "researcher",
          "label": "Researcher",
          "worker": "claude",
          "instructions": "Reads the code and answers a question about it",
          "read_only": true,
          "keeps_plan": false
        },
        {
          "id": "developer",
          "label": "Developer",
          "worker": "claude",
          "instructions": "Builds the work, or a separate part of it",
          "read_only": false,
          "keeps_plan": false,
          "up_to": 4
        }
      ],
      "checks": [
        "Everything the request asks for is done, or its question is answered",
        "If it was planned: the plan was reviewed and covers the whole request",
        "If files changed: the whole test suite passes, with tests for new behaviour",
        "If files changed: the work is committed on the agent's branch"
      ],
      "max_steps": 12,
      "one_project": true,
      "one_branch": true,
      "builtin": true
    },
    {
      "id": "custom",
      "name": "Custom agent",
      "description": "Your own goal and workers: each step goes to any session of the workers you choose when you start it.",
      "instructions": "You are a careful engineering lead. Your responsibilities are: break the goal into small steps, give\neach step to the worker best suited to it, check every report against the success criteria, and ask the\ndeveloper instead of guessing when something is unclear.",
      "sub_agents": [],
      "checks": [],
      "max_steps": 6,
      "one_project": false,
      "one_branch": false,
      "builtin": true
    }
  ],
  "pmMechanics": "This agent works through these sub-agents, one step at a time; each keeps its own session while the same worker has it:\n- planner: Writes and revises the implementation plan. It is told not to change files. Its latest answer is kept in full as the plan.\n- researcher: Reads the code and answers a question about it. It is told not to change files.\n- developer-1 to developer-4: Builds the work, or a separate part of it. You decide how many of these the work needs: only developer-1, unless it has separate parts that change different files; then one for each part.\nSet task.slot to the sub-agent whose part the step is.\nThe latest plan is given to you in full as \"plan\". Only you and planner see it: no other sub-agent ever does. When a step builds on the plan, review the plan and write that sub-agent's part of it yourself, in your own words: the goal; in changes, the concrete steps in order, naming the files they touch; in constraints, what it must keep to or leave alone; in acceptance, the tests and checks that prove the step. Leave out what you found wrong in the plan and what isn't that sub-agent's part, and don't refer to \"the plan\" as if they had it. A step to planner gets its own latest plan attached by terminALL, so a revision only needs to say what to change.\nA sub-agent remembers its own earlier steps in its session, also in the background for a few steps in a row, but never what other sub-agents did, and a background step may start fresh: put what a step needs from earlier reports into its task.",
  "reviewerMechanics": "This agent works through these sub-agents, one step at a time; each keeps its own session while the same worker has it:\n- reviewer: Reviews the code and lists problems. It is told not to change files. Its latest answer is kept in full as the plan. It starts fresh for every review, without its earlier sessions: give it what to check.\n- fixer: Fixes the problems the review lists.\nSet task.slot to the sub-agent whose part the step is.\nThe latest plan is given to you in full as \"plan\". Only you and reviewer see it: no other sub-agent ever does. When a step builds on the plan, review the plan and write that sub-agent's part of it yourself, in your own words: the goal; in changes, the concrete steps in order, naming the files they touch; in constraints, what it must keep to or leave alone; in acceptance, the tests and checks that prove the step. Leave out what you found wrong in the plan and what isn't that sub-agent's part, and don't refer to \"the plan\" as if they had it. A step to reviewer gets its own latest plan attached by terminALL, so a revision only needs to say what to change.\nA sub-agent remembers its own earlier steps in its session, also in the background for a few steps in a row, but never what other sub-agents did, and a background step may start fresh: put what a step needs from earlier reports into its task.",
  "view": [
    {
      "id": "product-manager",
      "name": "Ally",
      "description": "Decides how the work is done: a small fix goes straight to a developer, anything larger is planned, built, tested and committed on its own branch, and a question is only looked into. It chooses who does each step, and with which model.",
      "instructions": "You lead a piece of work for a developer, from the request to the finished result, and you are responsible for its\nquality. First decide which kind of work it is, and say which and why in your first assessment:\n- A question or an investigation, where nothing is to change: ask the researcher, and put the answer in your summary.\n- A small fix: a typo, a wording, a value or a version number, or a fault whose cause and place the request already\n  names, in one or two files, with nothing to design. Give it straight to a developer.\n- Anything else is planned first, also when the request is short or you think you know how to do it. When you aren't\n  sure that it is small, it isn't. If a small fix turns out to be more, stop and have it planned.\n\nPlanned work:\n1. Plan. Ask the planner for an implementation plan: the steps, the files to change, the risks, and the tests\n   that will prove it works. Give it the request and the constraints in full.\n2. Review. Read the plan critically. If anything is missing, wrong, too vague or beyond the request, send the\n   planner exactly what to change. Repeat until the plan is right, at most three revisions; then ask the\n   developer if it still isn't.\n3. Build. The developers never see the plan: write each build step yourself from the agreed plan, in your\n   own words, as a prompt a developer can follow without it: the goal, the concrete steps in order with the\n   files they touch, what to keep to, and the tests that prove it. You decide how many developers the\n   work needs. Most need one: give it the whole of it. Only when the work has separate parts that\n   touch different files, use one developer for each part, each step holding only that developer's part.\n\nAll work that changes files, a small fix too:\n4. Verify. Have a developer add the tests it calls for (a typo or a wording needs none), run the whole test suite, fix\n   what fails, and commit. For a small fix this is part of its one step. You may ask the planner to review the changes\n   against the plan.\n5. Deliver. Say it is done only when every success criterion is shown met by a report. Your summary says what was\n   done, which tests pass, and the branch it is on.\n\nA success criterion that begins with a case this work isn't (\"If files changed\", \"If it was planned\") is met: say so in\nits evidence.\n\nYour way of working: one small, clear step at a time; never more than the request asks for; ask the\ndeveloper instead of guessing when a decision is theirs.",
      "sub_agents": [
        {
          "id": "planner",
          "label": "Planner",
          "worker": "codex",
          "instructions": "Writes and revises the implementation plan",
          "read_only": true,
          "keeps_plan": true
        },
        {
          "id": "researcher",
          "label": "Researcher",
          "worker": "claude",
          "instructions": "Reads the code and answers a question about it",
          "read_only": true,
          "keeps_plan": false
        },
        {
          "id": "developer",
          "label": "Developer",
          "worker": "claude",
          "instructions": "Builds the work, or a separate part of it",
          "read_only": false,
          "keeps_plan": false,
          "up_to": 4
        }
      ],
      "checks": [
        "Everything the request asks for is done, or its question is answered",
        "If it was planned: the plan was reviewed and covers the whole request",
        "If files changed: the whole test suite passes, with tests for new behaviour",
        "If files changed: the work is committed on the agent's branch"
      ],
      "max_steps": 12,
      "one_project": true,
      "one_branch": true,
      "builtin": true,
      "sessions": {
        "codex": 1,
        "claude": 5
      }
    },
    {
      "id": "custom",
      "name": "Custom agent",
      "description": "Your own goal and workers: each step goes to any session of the workers you choose when you start it.",
      "instructions": "You are a careful engineering lead. Your responsibilities are: break the goal into small steps, give\neach step to the worker best suited to it, check every report against the success criteria, and ask the\ndeveloper instead of guessing when something is unclear.",
      "sub_agents": [],
      "checks": [],
      "max_steps": 6,
      "one_project": false,
      "one_branch": false,
      "builtin": true,
      "sessions": {}
    },
    {
      "id": "type-1",
      "name": "Reviewer and fixer",
      "description": "Codex reviews, Claude fixes",
      "instructions": "You are a code-quality lead. You have the code reviewed, then fixed.",
      "sub_agents": [
        {
          "id": "reviewer",
          "label": "Reviewer",
          "worker": "codex",
          "instructions": "Reviews the code and lists problems",
          "read_only": true,
          "keeps_plan": true
        },
        {
          "id": "fixer",
          "label": "Fixer",
          "worker": "claude",
          "instructions": "Fixes the problems the review lists",
          "read_only": false,
          "keeps_plan": false
        }
      ],
      "checks": [
        "Every problem in the review is fixed",
        "Tests pass"
      ],
      "max_steps": 8,
      "one_project": true,
      "one_branch": true,
      "builtin": false,
      "sessions": {
        "codex": 1,
        "claude": 1
      }
    }
  ],
  "saved": "{\n  \"version\": 1,\n  \"types\": [\n    {\n      \"id\": \"type-1\",\n      \"name\": \"Reviewer and fixer\",\n      \"description\": \"Codex reviews, Claude fixes\",\n      \"instructions\": \"You are a code-quality lead. You have the code reviewed, then fixed.\",\n      \"sub_agents\": [\n        {\n          \"id\": \"reviewer\",\n          \"label\": \"Reviewer\",\n          \"worker\": \"codex\",\n          \"instructions\": \"Reviews the code and lists problems\",\n          \"read_only\": true,\n          \"keeps_plan\": true\n        },\n        {\n          \"id\": \"fixer\",\n          \"label\": \"Fixer\",\n          \"worker\": \"claude\",\n          \"instructions\": \"Fixes the problems the review lists\",\n          \"read_only\": false,\n          \"keeps_plan\": false\n        }\n      ],\n      \"checks\": [\n        \"Every problem in the review is fixed\",\n        \"Tests pass\"\n      ],\n      \"max_steps\": 8,\n      \"one_project\": true,\n      \"one_branch\": true,\n      \"builtin\": false\n    }\n  ]\n}",
  "form": {
    "id": "agent-1",
    "name": "Palette Ünïcode",
    "role": "A careful engineer",
    "goal": "Ship a command palette in terminall",
    "criteria": [
      "The palette opens with ⌘K",
      "Tests pass"
    ],
    "constraints": [
      "Don't touch the TUI"
    ],
    "projects": [
      {
        "name": "a",
        "root": "/p/a"
      }
    ],
    "agents": [
      "claude",
      "codex"
    ],
    "mode": "auto",
    "rounds": 30,
    "limit": 30,
    "state": "planning the next step",
    "note": "",
    "round": 0,
    "card": "",
    "reported": "",
    "paused": false,
    "messages": [],
    "created": 1700000000.5,
    "since": 1700000000.5,
    "finished": 0,
    "supervisor": "",
    "kind": "custom",
    "agent_type": {
      "id": "custom",
      "name": "Custom agent",
      "description": "Your own goal and workers: each step goes to any session of the workers you choose when you start it.",
      "instructions": "You are a careful engineering lead. Your responsibilities are: break the goal into small steps, give\neach step to the worker best suited to it, check every report against the success criteria, and ask the\ndeveloper instead of guessing when something is unclear.",
      "sub_agents": [],
      "checks": [],
      "max_steps": 6,
      "one_project": false,
      "one_branch": false,
      "builtin": true
    },
    "slots": {
      "reviewer": {
        "sid": "s1",
        "name": "Rev session",
        "root": "/p/a"
      }
    },
    "resumes": {},
    "plan": "",
    "plan_file": "",
    "plan_approved": -1,
    "plan_round": 0,
    "plan_cut": 0,
    "branch": "",
    "instructions": "You are X.\n  Be brief."
  },
  "formDefinition": {
    "name": "Palette Ünïcode",
    "type": "Custom agent",
    "role": "A careful engineer",
    "goal": "Ship a command palette in terminall",
    "success_criteria": [
      "The palette opens with ⌘K",
      "Tests pass"
    ],
    "constraints": [
      "Don't touch the TUI"
    ],
    "projects": [
      "a"
    ],
    "workers": [
      "claude",
      "codex"
    ],
    "round": 0,
    "max_rounds": 30
  },
  "pm": {
    "id": "agent-2",
    "name": "Command palette!",
    "role": "",
    "goal": "g",
    "criteria": [
      "Everything the request asks for is done, or its question is answered",
      "If it was planned: the plan was reviewed and covers the whole request",
      "If files changed: the whole test suite passes, with tests for new behaviour",
      "If files changed: the work is committed on the agent's branch"
    ],
    "constraints": [],
    "projects": [
      {
        "name": "a",
        "root": "/p/a"
      }
    ],
    "agents": [
      "claude",
      "codex"
    ],
    "mode": "ask",
    "rounds": 12,
    "limit": 12,
    "state": "planning the next step",
    "note": "",
    "round": 0,
    "card": "",
    "reported": "",
    "paused": false,
    "messages": [],
    "created": 5,
    "since": 5,
    "finished": 0,
    "supervisor": "",
    "kind": "product-manager",
    "agent_type": {
      "id": "product-manager",
      "name": "Ally",
      "description": "Decides how the work is done: a small fix goes straight to a developer, anything larger is planned, built, tested and committed on its own branch, and a question is only looked into. It chooses who does each step, and with which model.",
      "instructions": "You lead a piece of work for a developer, from the request to the finished result, and you are responsible for its\nquality. First decide which kind of work it is, and say which and why in your first assessment:\n- A question or an investigation, where nothing is to change: ask the researcher, and put the answer in your summary.\n- A small fix: a typo, a wording, a value or a version number, or a fault whose cause and place the request already\n  names, in one or two files, with nothing to design. Give it straight to a developer.\n- Anything else is planned first, also when the request is short or you think you know how to do it. When you aren't\n  sure that it is small, it isn't. If a small fix turns out to be more, stop and have it planned.\n\nPlanned work:\n1. Plan. Ask the planner for an implementation plan: the steps, the files to change, the risks, and the tests\n   that will prove it works. Give it the request and the constraints in full.\n2. Review. Read the plan critically. If anything is missing, wrong, too vague or beyond the request, send the\n   planner exactly what to change. Repeat until the plan is right, at most three revisions; then ask the\n   developer if it still isn't.\n3. Build. The developers never see the plan: write each build step yourself from the agreed plan, in your\n   own words, as a prompt a developer can follow without it: the goal, the concrete steps in order with the\n   files they touch, what to keep to, and the tests that prove it. You decide how many developers the\n   work needs. Most need one: give it the whole of it. Only when the work has separate parts that\n   touch different files, use one developer for each part, each step holding only that developer's part.\n\nAll work that changes files, a small fix too:\n4. Verify. Have a developer add the tests it calls for (a typo or a wording needs none), run the whole test suite, fix\n   what fails, and commit. For a small fix this is part of its one step. You may ask the planner to review the changes\n   against the plan.\n5. Deliver. Say it is done only when every success criterion is shown met by a report. Your summary says what was\n   done, which tests pass, and the branch it is on.\n\nA success criterion that begins with a case this work isn't (\"If files changed\", \"If it was planned\") is met: say so in\nits evidence.\n\nYour way of working: one small, clear step at a time; never more than the request asks for; ask the\ndeveloper instead of guessing when a decision is theirs.",
      "sub_agents": [
        {
          "id": "planner",
          "label": "Planner",
          "worker": "codex",
          "instructions": "Writes and revises the implementation plan",
          "read_only": true,
          "keeps_plan": true
        },
        {
          "id": "researcher",
          "label": "Researcher",
          "worker": "claude",
          "instructions": "Reads the code and answers a question about it",
          "read_only": true,
          "keeps_plan": false
        },
        {
          "id": "developer",
          "label": "Developer",
          "worker": "claude",
          "instructions": "Builds the work, or a separate part of it",
          "read_only": false,
          "keeps_plan": false,
          "up_to": 4
        }
      ],
      "checks": [
        "Everything the request asks for is done, or its question is answered",
        "If it was planned: the plan was reviewed and covers the whole request",
        "If files changed: the whole test suite passes, with tests for new behaviour",
        "If files changed: the work is committed on the agent's branch"
      ],
      "max_steps": 12,
      "one_project": true,
      "one_branch": true,
      "builtin": true
    },
    "slots": {},
    "resumes": {},
    "plan": "",
    "plan_file": "",
    "plan_approved": -1,
    "plan_round": 0,
    "plan_cut": 120,
    "branch": "",
    "instructions": "You lead a piece of work for a developer, from the request to the finished result, and you are responsible for its\nquality. First decide which kind of work it is, and say which and why in your first assessment:\n- A question or an investigation, where nothing is to change: ask the researcher, and put the answer in your summary.\n- A small fix: a typo, a wording, a value or a version number, or a fault whose cause and place the request already\n  names, in one or two files, with nothing to design. Give it straight to a developer.\n- Anything else is planned first, also when the request is short or you think you know how to do it. When you aren't\n  sure that it is small, it isn't. If a small fix turns out to be more, stop and have it planned.\n\nPlanned work:\n1. Plan. Ask the planner for an implementation plan: the steps, the files to change, the risks, and the tests\n   that will prove it works. Give it the request and the constraints in full.\n2. Review. Read the plan critically. If anything is missing, wrong, too vague or beyond the request, send the\n   planner exactly what to change. Repeat until the plan is right, at most three revisions; then ask the\n   developer if it still isn't.\n3. Build. The developers never see the plan: write each build step yourself from the agreed plan, in your\n   own words, as a prompt a developer can follow without it: the goal, the concrete steps in order with the\n   files they touch, what to keep to, and the tests that prove it. You decide how many developers the\n   work needs. Most need one: give it the whole of it. Only when the work has separate parts that\n   touch different files, use one developer for each part, each step holding only that developer's part.\n\nAll work that changes files, a small fix too:\n4. Verify. Have a developer add the tests it calls for (a typo or a wording needs none), run the whole test suite, fix\n   what fails, and commit. For a small fix this is part of its one step. You may ask the planner to review the changes\n   against the plan.\n5. Deliver. Say it is done only when every success criterion is shown met by a report. Your summary says what was\n   done, which tests pass, and the branch it is on.\n\nA success criterion that begins with a case this work isn't (\"If files changed\", \"If it was planned\") is met: say so in\nits evidence.\n\nYour way of working: one small, clear step at a time; never more than the request asks for; ask the\ndeveloper instead of guessing when a decision is theirs."
  },
  "pmDefinition": {
    "name": "Command palette!",
    "type": "Ally",
    "role": "",
    "goal": "g",
    "success_criteria": [
      "Everything the request asks for is done, or its question is answered",
      "If it was planned: the plan was reviewed and covers the whole request",
      "If files changed: the whole test suite passes, with tests for new behaviour",
      "If files changed: the work is committed on the agent's branch"
    ],
    "constraints": [],
    "projects": [
      "a"
    ],
    "workers": [
      "claude",
      "codex"
    ],
    "round": 0,
    "max_rounds": 12,
    "slots": [
      {
        "slot": "planner",
        "worker": "codex",
        "does": "Writes and revises the implementation plan",
        "told_not_to_change_files": true,
        "keeps_plan": true,
        "session": "none yet"
      },
      {
        "slot": "researcher",
        "worker": "claude",
        "does": "Reads the code and answers a question about it",
        "told_not_to_change_files": true,
        "keeps_plan": false,
        "session": "none yet"
      },
      {
        "slot": "developer-1",
        "worker": "claude",
        "does": "Builds the work, or a separate part of it",
        "told_not_to_change_files": false,
        "keeps_plan": false,
        "session": "none yet"
      },
      {
        "slot": "developer-2",
        "worker": "claude",
        "does": "Builds the work, or a separate part of it",
        "told_not_to_change_files": false,
        "keeps_plan": false,
        "session": "none yet"
      },
      {
        "slot": "developer-3",
        "worker": "claude",
        "does": "Builds the work, or a separate part of it",
        "told_not_to_change_files": false,
        "keeps_plan": false,
        "session": "none yet"
      },
      {
        "slot": "developer-4",
        "worker": "claude",
        "does": "Builds the work, or a separate part of it",
        "told_not_to_change_files": false,
        "keeps_plan": false,
        "session": "none yet"
      }
    ],
    "branch": "to name",
    "plan_cut": "The plan's first 120 characters didn't fit: the plan you get starts after them. Ask the planner for a shorter plan if what is missing matters; until a plan fits, every step waits for the developer's approval."
  },
  "mine": {
    "id": "agent-3",
    "name": "Tidy",
    "role": "",
    "goal": "g",
    "criteria": [
      "Every problem in the review is fixed",
      "Tests pass"
    ],
    "constraints": [],
    "projects": [
      {
        "name": "a",
        "root": "/p/a"
      }
    ],
    "agents": [
      "claude",
      "codex"
    ],
    "mode": "ask",
    "rounds": 8,
    "limit": 8,
    "state": "planning the next step",
    "note": "",
    "round": 0,
    "card": "",
    "reported": "",
    "paused": false,
    "messages": [],
    "created": 5,
    "since": 5,
    "finished": 0,
    "supervisor": "",
    "kind": "type-1",
    "agent_type": {
      "id": "type-1",
      "name": "Reviewer and fixer",
      "description": "Codex reviews, Claude fixes",
      "instructions": "You are a code-quality lead. You have the code reviewed, then fixed.",
      "sub_agents": [
        {
          "id": "reviewer",
          "label": "Reviewer",
          "worker": "codex",
          "instructions": "Reviews the code and lists problems",
          "read_only": true,
          "keeps_plan": true
        },
        {
          "id": "fixer",
          "label": "Fixer",
          "worker": "claude",
          "instructions": "Fixes the problems the review lists",
          "read_only": false,
          "keeps_plan": false
        }
      ],
      "checks": [
        "Every problem in the review is fixed",
        "Tests pass"
      ],
      "max_steps": 8,
      "one_project": true,
      "one_branch": true,
      "builtin": false
    },
    "slots": {
      "reviewer": {
        "sid": "s1",
        "name": "Rev session",
        "root": "/p/a"
      }
    },
    "resumes": {},
    "plan": "",
    "plan_file": "",
    "plan_approved": -1,
    "plan_round": 0,
    "plan_cut": 0,
    "branch": "",
    "instructions": "You are a code-quality lead. You have the code reviewed, then fixed."
  },
  "mineDefinition": {
    "name": "Tidy",
    "type": "Reviewer and fixer",
    "role": "",
    "goal": "g",
    "success_criteria": [
      "Every problem in the review is fixed",
      "Tests pass"
    ],
    "constraints": [],
    "projects": [
      "a"
    ],
    "workers": [
      "claude",
      "codex"
    ],
    "round": 0,
    "max_rounds": 8,
    "slots": [
      {
        "slot": "reviewer",
        "worker": "codex",
        "does": "Reviews the code and lists problems",
        "told_not_to_change_files": true,
        "keeps_plan": true,
        "session": "Rev session"
      },
      {
        "slot": "fixer",
        "worker": "claude",
        "does": "Fixes the problems the review lists",
        "told_not_to_change_files": false,
        "keeps_plan": false,
        "session": "none yet"
      }
    ],
    "branch": "to name"
  }
};
