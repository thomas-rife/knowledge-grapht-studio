# CMSI 3300 intro AI content

`cmsi-3300-intro-ai.json` contains a 45-topic prerequisite DAG with 51 edges, seven published lessons, and two multiple-choice questions per lesson. Lesson and question tags use stable numeric node IDs compatible with the instructor editor. Question explanations are included for instructor review in this file; they are not inserted into student-visible question snippets.

The seven lessons cover agents/problem formulation; search; games/constraints; logic/planning; probability/Bayesian networks; machine learning; and MDPs/reinforcement learning. Lesson graph subsets contain 6–9 nodes including immediate prerequisites.

From the repository root:

```sh
# Validate content locally, without credentials or database requests.
node scripts/seed-cmsi-3300.cjs

# Inspect matching classes using the existing Supabase CLI credential.
node scripts/seed-cmsi-3300.cjs --inspect

# Replace the graph and add/upsert this seed's instructor-owned lessons/questions.
node scripts/seed-cmsi-3300.cjs --apply

# Replace only the saved CMSI 3300 graph; retain lessons/questions and their tags.
node scripts/seed-cmsi-3300.cjs --apply --graph-only --class-id=2

# If multiple CMSI 3300 classes exist, select the class explicitly.
node scripts/seed-cmsi-3300.cjs --apply --class-id=123
```

The runner verifies that the linked Supabase project matches `.env`, identifies the class's owning instructor, backs up its graph and content references under the ignored `data/backups/` directory, and applies the update in one transaction. It preserves existing numeric IDs when labels match. Topics referenced by existing lessons/questions, plus their prerequisites, are retained if they are not covered by the new curriculum. Seed IDs are moved when necessary to avoid overwriting a different old concept. Truly missing references and cyclic merged prerequisites stop the transaction before any data changes. A graph changed since the snapshot is also rejected. It does not delete other lessons, questions, or student activity. The final topic/lesson totals can therefore be higher than the base 45 topics and seven new lessons; the runner prints those totals. Existing seed lessons are matched by exact name within the selected class, so repeating the import does not create duplicate seed lessons or questions.

Live execution requires database-management access through the existing Supabase CLI login or the `SUPABASE_ACCESS_TOKEN` environment variable. No credentials belong in this seed or in chat.

The v2 graph stores deliberate React Flow `position` coordinates in the JSON itself. Read top to bottom: agent/problem foundations, separate search, game/constraint, logic, and probability branches, then machine learning and reinforcement learning beneath probability. All prerequisite arrows advance downward. Redundant transitive edges are omitted. The application renderer is unchanged. `--graph-only` replaces graph nodes/edges and coordinates without recreating or editing lessons/questions; referenced older topics are retained separately to preserve existing tags.
