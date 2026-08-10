/**
 * electron-builder 없이 직접 Linux 포터블 앱을 만드는 스크립트
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const ELECTRON_DIR = path.join(ROOT, 'node_modules', 'electron', 'dist')
const OUT = path.join(ROOT, 'out', 'linux-unpacked')
const RESOURCES = path.join(OUT, 'resources', 'app')

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (entry.isDirectory()) copyDir(s, d)
    else fs.copyFileSync(s, d)
  }
}

// 1. Electron 바이너리 복사
console.log('📦 Electron 바이너리 복사 중...')
if (!fs.existsSync(ELECTRON_DIR)) {
  console.error('❌ Electron dist 없음:', ELECTRON_DIR)
  process.exit(1)
}
fs.mkdirSync(OUT, { recursive: true })
for (const entry of fs.readdirSync(ELECTRON_DIR, { withFileTypes: true })) {
  const s = path.join(ELECTRON_DIR, entry.name)
  const d = path.join(OUT, entry.name)
  if (entry.name === 'electron') {
    // 앱 이름으로 복사
    const target = path.join(OUT, 'datacenter-designer-3d')
    fs.copyFileSync(s, target)
    fs.chmodSync(target, 0o755)
  } else if (entry.isDirectory()) {
    copyDir(s, d)
  } else {
    fs.copyFileSync(s, d)
  }
}

// 2. resources/app 폴더에 앱 파일 복사
console.log('📂 앱 파일 복사 중...')
fs.mkdirSync(RESOURCES, { recursive: true })

// package.json (main 필드 필요)
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
fs.writeFileSync(path.join(RESOURCES, 'package.json'), JSON.stringify({
  name: pkg.name,
  version: pkg.version,
  main: pkg.main,
}, null, 2))

// dist/ 복사
copyDir(path.join(ROOT, 'dist'), path.join(RESOURCES, 'dist'))
// dist-electron/ 복사
copyDir(path.join(ROOT, 'dist-electron'), path.join(RESOURCES, 'dist-electron'))

console.log('✅ 빌드 완료:', OUT)
console.log('   실행: out/linux-unpacked/datacenter-designer-3d')
