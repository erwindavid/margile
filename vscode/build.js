'use strict';
// Before the extension is packaged: it reads the board with the code of margile.
const fs = require('node:fs');
const path = require('node:path');

fs.copyFileSync(path.join(__dirname, '..', 'lib', 'board.js'), path.join(__dirname, 'board.js'));
