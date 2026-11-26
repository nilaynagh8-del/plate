/** Public nutrition databases (no account needed). Only the search text leaves the device. */

export interface DbFood {
  id: string
  name: string
  brand?: string
  source: 'USDA' | 'Open Food Facts'
  unit: 'serving' | 'g'
  quantity: number
  servingLabel?: string
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
  sugar?: number
  sodium?: number
  image?: string
}

const n = (v: any) => (typeof v === 'number' && isFinite(v) ? v : parseFloat(v) || 0)

function titleCase(s: string) {
  return s
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\s+/g, ' ')
    .trim()
}

export async function searchUSDA(q: string, key: string, signal?: AbortSignal): Promise<DbFood[]> {
  // Generic foods only; branded products come from Open Food Facts
  const res = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(key || 'DEMO_KEY')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: q, pageSize: 15, dataType: ['Foundation', 'SR Legacy', 'Survey (FNDDS)'] }),
    signal,
  })
  if (!res.ok) throw new Error('USDA unavailable')
  const j = await res.json()
  return (j.foods || []).map((f: any): DbFood => {
    const nutrients: any[] = f.foodNutrients || []
    const get = (num: string, name?: RegExp) => {
      const x =
        nutrients.find((fn) => fn.nutrientNumber === num) ||
        (name ? nutrients.find((fn) => name.test(fn.nutrientName || '') && !/kj/i.test(fn.unitName || '')) : undefined)
      return x ? n(x.value) : 0
    }
    const measures: any[] = (f.foodMeasures || []).filter((m: any) => m.gramWeight > 0 && !/not specified/i.test(m.disseminationText || ''))
    const measure = measures.find((m) => !/(cup|tbsp|tsp|tablespoon|teaspoon|fl oz|\boz\b|lb|slice|piece)/i.test(m.disseminationText || '')) || measures[0]
    const grams = measure ? Math.round(n(measure.gramWeight)) : 0
    return {
      id: 'usda-' + f.fdcId,
      name: f.description || '',
      source: 'USDA',
      unit: 'g',
      quantity: grams || 100,
      servingLabel: grams ? `${measure.disseminationText} (${grams} g)` : undefined,
      calories: get('208') || get('957') || get('958') || get('-', /^energy/i),
      protein: get('203', /^protein/i),
      carbs: get('205', /^carbohydrate/i),
      fat: get('204', /^total lipid/i),
      fiber: get('291', /fiber/i),
      sugar: get('269', /sugars, total|total sugars/i),
      sodium: get('307', /^sodium/i),
    }
  })
}

export async function searchOFF(q: string, signal?: AbortSignal): Promise<DbFood[]> {
  const url = new URL('https://world.openfoodfacts.org/cgi/search.pl')
  url.searchParams.set('search_terms', q)
  url.searchParams.set('search_simple', '1')
  url.searchParams.set('action', 'process')
  url.searchParams.set('json', '1')
  url.searchParams.set('page_size', '20')
  url.searchParams.set('fields', 'code,product_name,brands,nutriments,serving_size,serving_quantity,image_front_small_url')
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error('Open Food Facts unavailable')
  const j = await res.json()
  return (j.products || [])
    .filter((p: any) => p.product_name && p.nutriments && (p.nutriments['energy-kcal_100g'] != null || p.nutriments['energy-kcal_serving'] != null))
    .map((p: any): DbFood => {
      const nu = p.nutriments
      const sq = n(p.serving_quantity)
      return {
        id: 'off-' + p.code,
        name: String(p.product_name).trim(),
        brand: p.brands ? String(p.brands).split(',')[0].trim() : undefined,
        source: 'Open Food Facts',
        unit: 'g',
        quantity: sq || 100,
        servingLabel: p.serving_size ? String(p.serving_size) : undefined,
        calories: n(nu['energy-kcal_100g']) || (sq ? (n(nu['energy-kcal_serving']) * 100) / sq : 0),
        protein: n(nu.proteins_100g),
        carbs: n(nu.carbohydrates_100g),
        fat: n(nu.fat_100g),
        fiber: n(nu.fiber_100g),
        sugar: n(nu.sugars_100g),
        sodium: n(nu.sodium_100g) * 1000,
        image: p.image_front_small_url,
      }
    })
}

export async function searchFoods(q: string, usdaKey: string, signal?: AbortSignal): Promise<DbFood[]> {
  const [a, b] = await Promise.allSettled([searchUSDA(q, usdaKey, signal), searchOFF(q, signal)])
  const usda = a.status === 'fulfilled' ? a.value : []
  const off = b.status === 'fulfilled' ? b.value : []
  if (a.status === 'rejected' && b.status === 'rejected') throw new Error('Food databases are unreachable right now.')
  // Generic foods first (ranked by how well the name matches), then branded products
  const ql = q.toLowerCase().trim()
  const score = (f: DbFood) => {
    const nm = f.name.toLowerCase()
    let sc = nm.startsWith(ql) ? 0 : nm.includes(ql) ? 1 : 2
    if (/\braw\b/.test(nm)) sc -= 0.5
    if (!f.calories) sc += 5
    return sc
  }
  const generic = usda.filter((f) => f.calories > 0).sort((x, y) => score(x) - score(y)).slice(0, 10)
  const branded = off.sort((x, y) => score(x) - score(y)).slice(0, 20)
  return [...generic, ...branded]
}
