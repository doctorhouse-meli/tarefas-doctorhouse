import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';

test('senhas são guardadas com hash e o login aceita e atualiza senhas antigas em texto puro',()=>{
  const c=vm.createContext({crypto,Buffer,process:{env:{SESSION_SECRET:'k'}},Date});
  const source=fs.readFileSync(new URL('../src/server.js',import.meta.url),'utf8');
  vm.runInContext(source.slice(source.indexOf('const TZ ='),source.lastIndexOf('if (process.argv[1]')).replaceAll('export ',''),c);
  const hash=c.hashPassword('segredo');
  assert.match(hash,/^scrypt\$/);
  assert.notEqual(c.hashPassword('segredo'),hash);
  assert.equal(c.verifyPassword('segredo',hash),true);
  assert.equal(c.verifyPassword('errada',hash),false);
  assert.equal(c.verifyPassword('legado','legado'),true);
  assert.equal(c.verifyPassword('legad','legado'),false);
  assert.equal(c.isPasswordHash('legado'),false);
});

test('o navegador guarda o token da sessão, nunca a senha',()=>{
  const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
  const save=app.slice(app.indexOf('function saveSessionLogin'),app.indexOf('function getSessionLogin'));
  assert.doesNotMatch(save,/senha/);
  assert.match(save,/token: authToken/);
});
