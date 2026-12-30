const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')

function validateKaisouMaterials(data) {
  const entries = Object.entries(data)
  assert.ok(entries.length > 0)

  for (const [shipId, mat] of entries) {
    assert.match(shipId, /^\d+$/)
    assert.equal(typeof mat.ammo, 'number')
    assert.equal(typeof mat.steel, 'number')
    assert.ok(Array.isArray(mat.consumable))
    assert.ok(Array.isArray(mat.equipment))
    for (const pair of mat.consumable) {
      assert.equal(pair.length, 2)
      assert.equal(typeof pair[0], 'number')
      assert.ok(typeof pair[1] === 'number' && pair[1] > 0)
    }
    for (const row of mat.equipment) {
      assert.ok(Array.isArray(row))
      assert.ok(row.length === 2 || row.length === 3, `invalid equipment tuple length for ship ${shipId}`)
      assert.ok(Number.isInteger(row[0]) && row[0] > 0, `invalid equipment id for ship ${shipId}`)
      assert.ok(Number.isInteger(row[1]) && row[1] > 0, `invalid equipment count for ship ${shipId}`)
      if (row.length === 3) {
        assert.ok(Number.isInteger(row[2]) && row[2] >= 0 && row[2] <= 10, `invalid equipment stars for ship ${shipId}`)
      }
    }

    // Legacy 899 is only permitted alongside real equipment 87 (transition dual-emit).
    const hasLegacy899 = mat.consumable.some(pair => pair[0] === 899)
    const hasReal87 = mat.equipment.some(row => row[0] === 87)
    if (hasLegacy899) {
      assert.ok(hasReal87, `standalone legacy 899 without equipment 87 on ship ${shipId}`)
    }
  }
}

describe('bundled assets & i18n integrity', () => {
  it('validates assets/kaisou_materials.json schema, semantics, and legacy 899 rule', () => {
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/kaisou_materials.json'), 'utf8'))
    validateKaisouMaterials(data)

    const entries = Object.entries(data)
    const nonEmptyEquip = entries.filter(([, mat]) => mat.equipment.length > 0)
    assert.ok(nonEmptyEquip.length >= 5, 'expected at least 5 ships with equipment costs')
    assert.ok(entries.some(([, mat]) => mat.consumable.some(p => p[0] === 104)), 'expected consumable 104 entries')

    assert.ok(data['136'].equipment.some(r => r[0] === 87 && r[1] === 2))

    assert.ok(data['488'].equipment.some(r => r[0] === 129 && r[1] === 1 && r[2] === 10))
    assert.ok(data['488'].equipment.some(r => r[0] === 30 && r[1] === 1 && r[2] === 4))
    assert.ok(data['488'].consumable.some(p => p[0] === 104 && p[1] === 3))

    assert.ok(data['158'].equipment.some(r => r[0] === 129 && r[1] === 1 && r[2] === 10))
    assert.ok(data['158'].equipment.some(r => r[0] === 28 && r[1] === 1 && r[2] === 4))
    assert.ok(data['158'].consumable.some(p => p[0] === 104 && p[1] === 3))

    assert.ok(data['264'].equipment.some(r => r[0] === 129 && r[1] === 2 && r[2] === 10))
    assert.ok(data['264'].equipment.some(r => r[0] === 30 && r[1] === 1 && r[2] === 4))
    assert.ok(data['264'].consumable.some(p => p[0] === 104 && p[1] === 4))

    assert.ok(data['649'].equipment.some(r => r[0] === 129 && r[1] === 1 && r[2] === 10))
    assert.ok(data['649'].equipment.some(r => r[0] === 28 && r[1] === 1 && r[2] === 4))
    assert.ok(data['649'].consumable.some(p => p[0] === 104 && p[1] === 2))

    // Rejects old-format standalone 899 without equipment 87
    assert.throws(() => {
      validateKaisouMaterials({
        136: { ammo: 9900, steel: 9800, consumable: [[58, 3], [899, 2]], equipment: [] },
      })
    }, /standalone legacy 899/)

    // Accepts transition dual-emit (both 899 and equipment 87)
    assert.doesNotThrow(() => {
      validateKaisouMaterials({
        136: { ammo: 9900, steel: 9800, consumable: [[58, 3], [899, 2]], equipment: [[87, 2]] },
      })
    })
  })

  it('validates assets/initial_equip_ships.json schema', () => {
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/initial_equip_ships.json'), 'utf8'))
    const entries = Object.entries(data)
    assert.ok(entries.length > 0)

    for (const [equipId, providers] of entries) {
      assert.match(equipId, /^\d+$/)
      assert.ok(Array.isArray(providers))
      for (const item of providers) {
        assert.equal(typeof item.name, 'string')
        assert.ok(item.name.length > 0)
        assert.ok(typeof item.level === 'number' && item.level >= 1)
      }
    }
  })

  it('keeps all i18n locale files in sync with identical key sets', () => {
    const locales = ['en-US', 'zh-CN', 'zh-TW', 'ja-JP']
    const keySets = locales.map(locale => {
      const content = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', `${locale}.json`), 'utf8'))
      return { locale, keys: Object.keys(content).sort(), content }
    })

    const base = keySets[0]
    for (const entry of keySets) {
      for (const k of entry.keys) {
        assert.ok(typeof entry.content[k] === 'string' && entry.content[k].length > 0, `empty translation for ${entry.locale}.${k}`)
      }
    }
    for (const entry of keySets.slice(1)) {
      assert.deepEqual(entry.keys, base.keys, `i18n keys mismatch between ${base.locale} and ${entry.locale}`)
    }

    // D10: poi __ does not support {placeholder} interpolation
    const newEquipKeys = [
      '★max',
      'Equipment consumed by this plan',
      'Planned remodel will consume the following equipment',
      'The plugin will NOT consume equipment automatically',
      'Inventory may lag after consumption',
      'Shared inventory across plans',
      'Equipped (excluded)',
      'Locked (excluded)',
      'Equipment shortage for next remodel',
    ]
    for (const entry of keySets) {
      for (const k of newEquipKeys) {
        assert.ok(k in entry.content, `missing key ${entry.locale}.${k}`)
        assert.doesNotMatch(entry.content[k], /\{[^}]+\}/, `unexpected placeholder in ${entry.locale}.${k}`)
      }
    }

    // Terminology & exact value checks for dedup & Chinese remodel wording
    const byLocale = Object.fromEntries(keySets.map(e => [e.locale, e.content]))
    for (const locale of ['zh-CN', 'zh-TW']) {
      for (const [k, val] of Object.entries(byLocale[locale])) {
        assert.doesNotMatch(val, /改[装裝]/, `${locale}.${k} must use 改造 instead of 改装/改裝`)
      }
    }
    assert.equal(byLocale['en-US']['This ship already has an active plan'], 'This ship already has an active plan')
    assert.equal(byLocale['zh-CN']['This ship already has an active plan'], '该船只已有进行中的计划')
    assert.equal(byLocale['zh-TW']['This ship already has an active plan'], '該船隻已有進行中的計劃')
    assert.equal(byLocale['zh-CN']['Edit existing plan'], '编辑已有计划')
    assert.equal(byLocale['zh-TW']['Edit existing plan'], '編輯已有計劃')
    assert.equal(byLocale['ja-JP']['Update target to'], '目標を更新')
    assert.equal(byLocale['en-US']['This plan is no longer editable'], 'This plan is no longer editable')
    assert.equal(byLocale['zh-CN']['This plan is no longer editable'], '该计划已不可编辑')
    assert.equal(byLocale['zh-TW']['This plan is no longer editable'], '該計劃已不可編輯')
    assert.equal(byLocale['ja-JP']['This plan is no longer editable'], 'この計画は編集できなくなりました')
  })

  it('removes legacy 899 boiler label from useitem-icon.tsx', () => {
    const source = fs.readFileSync(path.join(ROOT, 'utils/components/useitem-icon.tsx'), 'utf8')
    assert.doesNotMatch(source, /899\s*:\s*['"]缶['"]/)
  })
})
