/**
 * SillyTavern Server Plugin entry ("Gatekeeper Mode").
 *
 * Launches the standalone WorldTree Agent Gateway on port 3721 alongside SillyTavern
 * and shuts it down cleanly when SillyTavern exits.
 * Does NOT register routes on SillyTavern's Express router so CSRF protection stays 100% intact.
 */
import { startServer, stopServer } from './server/index.js';

export const info = {
  id: 'worldtree-rp',
  name: 'WorldTree RP',
  description: '零侵入酒馆的本地 Agent 网关 + 世界树三级检索知识仓库（随酒馆自动启停）',
};

export async function init(_router) {
  try {
    await startServer();
    console.log('[WorldTree Plugin] 已随酒馆自动启动：http://127.0.0.1:3721');
  } catch (err) {
    // Never crash SillyTavern if port 3721 is already occupied by a manual instance
    console.error('[WorldTree Plugin] 启动网关失败（请检查 3721 端口是否已被手动启动的实例占用）:', err.message);
  }
}

export async function exit() {
  await stopServer();
}
