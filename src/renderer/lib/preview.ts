import type { SkillsData } from './types'

export const previewSkills: SkillsData = {
          skills: [
            { name: 'code-review', type: 'directory', path: 'code-review/', description: 'Review code changes for correctness, regressions, and missing test coverage.', links: { claude: { path: '~/.claude/skills/code-review', healthy: true }, cursor: { path: '~/.cursor/skills-cursor/code-review', healthy: true }, copilot: { path: '~/.copilot/skills/code-review', healthy: true } }, inactive: ['gemini'] },
            { name: 'debugging', type: 'directory', path: 'debugging/', description: 'Trace failing behavior, isolate the root cause, and propose the smallest reliable fix.', links: { claude: { path: '~/.claude/skills/debugging', healthy: true }, gemini: { path: '~/.gemini/config/skills/debugging', healthy: true } }, inactive: [] },
            { name: 'testing-helpers', type: 'directory', path: 'testing-helpers/', description: 'Generate targeted test scaffolding and narrow validation workflows for edited code.', links: { cursor: { path: '~/.cursor/skills-cursor/testing-helpers', healthy: false }, codex: { path: '~/.codex/skills/testing-helpers', healthy: true } }, inactive: ['claude'] },
            { name: 'refactoring', type: 'directory', path: 'refactoring/', description: 'Restructure code while preserving behavior and keeping changes incremental.', links: { claude: { path: '~/.claude/skills/refactoring', healthy: true }, cursor: { path: '~/.cursor/skills-cursor/refactoring', healthy: true }, gemini: { path: '~/.gemini/config/skills/refactoring', healthy: true }, copilot: { path: '~/.copilot/skills/refactoring', healthy: true } }, inactive: [] },
            { name: 'documentation', type: 'file', path: 'documentation.md', description: 'Draft and revise docs with concise technical explanations and examples.', links: { claude: { path: '~/.claude/skills/documentation.md', healthy: true } }, inactive: [] },
            { name: 'git-workflow', type: 'directory', path: 'git-workflow/', description: 'Guide branching, commit hygiene, and safe repository operations during development.', links: {}, inactive: [] },
            { name: 'api-design', type: 'directory', path: 'api-design/', description: 'Design stable interfaces with clear contracts, edge cases, and evolution paths.', links: { gemini: { path: '~/.gemini/config/skills/api-design', healthy: true }, codex: { path: '~/.codex/skills/api-design', healthy: true }, openclaw: { path: '~/.openclaw/skills/api-design', healthy: true } }, inactive: [] },
            { name: 'performance', type: 'directory', path: 'performance/', description: 'Profile bottlenecks and recommend focused optimizations with measurable impact.', links: { cursor: { path: '~/.cursor/skills-cursor/performance', healthy: true } }, inactive: ['copilot', 'claude'] },
          ],
          total: 8,
          healthy: 14,
          broken: 1,
          orphans: 5,
          orphanDetails: [
            { name: 'deploy-project', app: 'gemini', path: '~/.gemini/config/skills/deploy-project', isSymlink: false, description: 'Deploy an application using the project configuration.' },
            { name: 'firebase-basics', app: 'gemini', path: '~/.gemini/config/plugins/firebase/skills/firebase-basics', isSymlink: false, readOnly: true, source: 'plugin', description: 'Set up Firebase services for your app.' },
            { name: 'generative-ui', app: 'gemini', path: '~/.gemini/antigravity/builtin/skills/generative-ui', isSymlink: false, readOnly: true, source: 'built-in', description: 'Create interfaces with Antigravity.' },
            { name: 'old-snippets', app: 'cursor', path: '~/.cursor/skills-cursor/old-snippets', isSymlink: false },
            { name: 'legacy-rules', app: 'claude', path: '~/.claude/skills/legacy-rules', isSymlink: false }
          ]
        }

for (const skill of previewSkills.skills) skill.hubPath = `~/.allskills/${skill.path.replace(/\/$/, '')}`
previewSkills.healthy = previewSkills.skills.reduce((count, skill) => count + Object.values(skill.links).filter((link) => link.healthy).length, 0)
