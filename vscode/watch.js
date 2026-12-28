'use strict';
// "margile watch" in a process of its own, so that VS Code never waits for it. It ends with the extension.
process.on('disconnect', () => process.exit());
process.exitCode = require('./margile/lib/cli').main(['watch', process.argv[2]]);
