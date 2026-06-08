const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

// Simple Node HTTP Server
const server = http.createServer((req, res) => {
  let relativeUrl = req.url === '/' ? '/index.html' : req.url;
  
  // Prevent directory traversal
  let filePath = path.join(__dirname, relativeUrl);
  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const ext = path.extname(filePath);
  let contentType = 'text/html';
  if (ext === '.js') contentType = 'application/javascript';
  else if (ext === '.css') contentType = 'text/css';
  else if (ext === '.png') contentType = 'image/png';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
    } else {
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content, 'utf-8');
    }
  });
});

const port = 8085;

server.listen(port, async () => {
  console.log(`[TEST SERVER] Running on http://localhost:${port}`);

  let browser;
  let pass = true;

  try {
    browser = await puppeteer.launch({
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-gpu'
      ]
    });

    const page = await browser.newPage();
    
    // Intercept API calls
    await page.setRequestInterception(true);
    page.on('request', request => {
      if (request.url().includes('script.google.com')) {
        request.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([{ initials: 'TST', score: 100 }])
        });
      } else {
        request.continue();
      }
    });

    await page.goto(`http://localhost:${port}`);
    console.log('[TEST] Game page loaded in browser.');

    // Assertion 1: Canvas element exists
    const canvasExists = await page.evaluate(() => !!document.getElementById('gameCanvas'));
    console.log(canvasExists ? '✅ [T1] Canvas exists in DOM' : '❌ [T1] Canvas element not found');
    if (!canvasExists) pass = false;

    // Assertion 2: Initial Game State is 'START'
    const initialState = await page.evaluate(() => window.gameState);
    console.log(initialState === 'START' ? '✅ [T2] Initial state is START' : `❌ [T2] Initial state is ${initialState}`);
    if (initialState !== 'START') pass = false;

    // Assertion 3: Pressing Space transitions state to 'PLAYING'
    await page.keyboard.press('Space');
    await new Promise(r => setTimeout(r, 150)); // Wait for game start tick
    const playingState = await page.evaluate(() => window.gameState);
    console.log(playingState === 'PLAYING' ? '✅ [T3] Game state successfully transitioned to PLAYING' : `❌ [T3] Game state is ${playingState}`);
    if (playingState !== 'PLAYING') pass = false;

    // Assertion 4: Pressing arrow key changes movement direction
    await page.keyboard.press('ArrowDown');
    await new Promise(r => setTimeout(r, 150)); // Wait for game tick to update direction
    const nextDir = await page.evaluate(() => window.nextDirection);
    console.log(nextDir === 'DOWN' ? '✅ [T4] Direction updated to DOWN' : `❌ [T4] Direction is ${nextDir}`);
    if (nextDir !== 'DOWN') pass = false;

    // Assertion 5: Prevent immediate 180-degree self-collision
    await page.keyboard.press('ArrowUp');
    await new Promise(r => setTimeout(r, 50));
    const finalDir = await page.evaluate(() => window.nextDirection);
    console.log(finalDir === 'DOWN' ? '✅ [T5] Prevented illegal 180-degree turn' : `❌ [T5] Turned illegally to ${finalDir}`);
    if (finalDir !== 'DOWN') pass = false;

    // Assertion 6: Wall Collision transitions to GameOver or Initials screen
    await page.evaluate(() => {
        window.snake[0] = { x: -1, y: 0 }; // Push head off-screen
        window.updateGame();
    });
    const stateAfterCrash = await page.evaluate(() => window.gameState);
    const validEndState = stateAfterCrash === 'GAME_OVER' || stateAfterCrash === 'INITIALS_INPUT';
    console.log(validEndState ? `✅ [T6] Collision triggered terminal state (${stateAfterCrash})` : `❌ [T6] State after crash is ${stateAfterCrash}`);
    if (!validEndState) pass = false;

  } catch (err) {
    console.error('❌ E2E test execution error:', err);
    pass = false;
  } finally {
    if (browser) await browser.close();
    server.close();
    console.log(pass ? '\n🎉 ALL E2E VERIFICATION TESTS PASSED' : '\n💥 SOME VERIFICATION TESTS FAILED');
    process.exit(pass ? 0 : 1);
  }
});
