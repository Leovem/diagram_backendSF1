const express = require('express');
const router = express.Router();

const { generateFlutterProject } = require('./controllers/generateFlutterProjectController');

router.post('/generate-flutter-project', generateFlutterProject);

module.exports = router;