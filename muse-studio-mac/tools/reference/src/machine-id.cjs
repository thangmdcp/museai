const fs = require('node:fs');
const path = require('node:path');
const { createHash, verify } = require('node:crypto');
const { execFileSync } = require('node:child_process');

function machineId() {
  if (process.platform !== 'win32') throw new Error('License hien chi ho tro Windows.');
  const output = execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'], { encoding: 'utf8', windowsHide: true });
  const identity = output.match(/MachineGuid\s+REG_SZ\s+([a-f0-9-]+)/i)?.[1];
  if (!identity) throw new Error('Khong doc duoc ma may Windows.');
  return createHash('sha256').update('MuseStudio:v1:' + identity.toLowerCase()).digest('hex').toUpperCase();
}

module.exports = { machineId };

