---
id: pure-lib
name: Pure logic in src/lib
paths: ['src/lib/**/*.ts']
---

Code in `src/lib` is pure logic: no `react`, and no runtime import of `@wealthfolio/addon-sdk` (type imports are fine). A behavior change needs a test next to it, in the same folder.
