import JSZip from 'jszip'
import { importData, extractImageMeta } from '../zupu/utils/localDb'
import {
  zupu,
  snapshot,
  applyImportedData,
  saveNow,
  clearAllImages,
  saveImage,
  getImageUrl,
  canEditZupu,
} from './zupu'

const MAX_IMPORT_SIZE = 200 * 1024 * 1024
const MAX_ZIP_ENTRIES = 10000
const MAX_ZIP_UNCOMPRESSED = 1024 * 1024 * 1024

function exportFileName() {
  return '族谱数据.zip'
}

export async function exportZupuData() {
  const data = snapshot()
  const images = Object.values(zupu.images)
  const imagesMeta = {}
  for (const img of images) {
    imagesMeta[img.id] = {
      id: img.id,
      personId: img.personId,
      format: img.format,
      kind: img.kind,
    }
  }

  const zip = new JSZip()
  zip.file('data.json', JSON.stringify({ ...data, images: imagesMeta }, null, 2))

  for (const img of images) {
    const url = getImageUrl(img.id)
    if (!url) continue
    try {
      const res = await fetch(url)
      if (!res.ok) continue
      const blob = await res.blob()
      zip.file(`images/${img.personId}/${img.id}.${img.format}`, blob)
    } catch {
      // 忽略单张图片下载失败
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = exportFileName()
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export async function importZupuFile(file) {
  if (!canEditZupu.value) throw new Error('请先登录管理员账号')
  if (file.size > MAX_IMPORT_SIZE) {
    throw new Error(
      `文件过大（${(file.size / 1024 / 1024).toFixed(1)} MB），最大支持 ${MAX_IMPORT_SIZE / 1024 / 1024} MB`,
    )
  }

  if (file.name.toLowerCase().endsWith('.zip')) {
    const zip = await JSZip.loadAsync(file)
    const entries = Object.values(zip.files).filter((f) => !f.dir)
    if (entries.length > MAX_ZIP_ENTRIES) {
      throw new Error(`Zip 包含过多文件（${entries.length}），最大支持 ${MAX_ZIP_ENTRIES} 个`)
    }
    let totalUncompressed = 0
    for (const entry of entries) {
      const size = entry?._data?.uncompressedSize ?? 0
      totalUncompressed += size
      if (totalUncompressed > MAX_ZIP_UNCOMPRESSED) {
        throw new Error(
          `Zip 解压后体积过大，最大支持 ${MAX_ZIP_UNCOMPRESSED / 1024 / 1024} MB`,
        )
      }
    }

    const jsonFile = zip.file('data.json')
    if (!jsonFile) throw new Error('Zip 缺少 data.json')
    const jsonStr = await jsonFile.async('string')
    const data = importData(jsonStr)
    const parsed = JSON.parse(jsonStr)
    const imagesMeta = extractImageMeta(parsed)

    await clearAllImages()

    if (imagesMeta) {
      for (const meta of Object.values(imagesMeta)) {
        const path = `images/${meta.personId}/${meta.id}.${meta.format}`
        const imgFile = zip.file(path)
        if (!imgFile) continue
        const blob = await imgFile.async('blob')
        await saveImage(
          { id: meta.id, personId: meta.personId, format: meta.format, kind: meta.kind },
          blob,
        )
      }
    }

    applyImportedData(data)
    await saveNow()
    return data
  }

  await clearAllImages()
  const text = await file.text()
  const data = importData(text)
  applyImportedData(data)
  await saveNow()
  return data
}
