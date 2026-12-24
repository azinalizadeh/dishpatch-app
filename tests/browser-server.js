import { createApp } from '../apps/api/server.js';
createApp({database:':memory:'}).listen(3100,'127.0.0.1');
