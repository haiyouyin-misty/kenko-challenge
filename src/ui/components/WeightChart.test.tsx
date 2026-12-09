import { cloneElement, type ReactElement } from 'react'
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { buildWeightSeries } from '@/domain/weight'
import { addDays } from '@/domain/date'
import { WeightChart } from './WeightChart'

/**
 * jsdom には画面の広さが無く、ResponsiveContainer は何も描かない。
 * 広さを与えて、実際に線が何本描かれるかを数える。
 */
vi.mock('recharts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('recharts')>()
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) =>
      cloneElement(children, { width: 600, height: 224 } as Record<string, unknown>),
  }
})

/** 架空の体重。2026-11-01 から連続した日に記録する */
function makeSeries(count: number) {
  const weights = [65.4, 65.1, 65.6, 64.9, 65.2, 65.0, 64.8, 65.3, 64.7, 65.5, 65.0, 64.9]
  const records = Array.from({ length: count }, (_, index) => ({
    date: addDays('2026-11-01', index),
    weight: weights[index % weights.length],
  }))
  return buildWeightSeries(records)
}

describe('WeightChart：体重の線は 1 本だけ', () => {
  it.each([2, 3, 4, 5, 7, 8, 12])('体重を %i 日記録しても、線は 1 本（記録した体重だけ）', (count) => {
    const { container } = render(<WeightChart series={makeSeries(count)} />)

    // 描かれた線（路）の数
    expect(container.querySelectorAll('.recharts-line-curve')).toHaveLength(1)
    // 点は、実際に記録した日の数だけ（補助線の点が混ざらない）
    expect(container.querySelectorAll('.recharts-line-dots circle')).toHaveLength(count)
  })

  it('移動平均の濃い線（太さ 3）は描かれない', () => {
    const { container } = render(<WeightChart series={makeSeries(8)} />)
    const widths = [...container.querySelectorAll('.recharts-line-curve')].map((path) =>
      path.getAttribute('stroke-width'),
    )
    expect(widths).toEqual(['2'])
  })

  it('縦軸の数値は、左端が切れない位置から描かれる', () => {
    const { container } = render(<WeightChart series={makeSeries(8)} />)
    const ticks = [...container.querySelectorAll('text[orientation="left"]')]
    expect(ticks.length).toBeGreaterThan(1)
    // 数値の右端が軸の位置（x）。左の余白が負だと、数値の幅（約 36px）が
    // 描画領域の左（x = 0）からはみ出して切れる。
    for (const tick of ticks) {
      expect(Number(tick.getAttribute('x'))).toBeGreaterThanOrEqual(36)
    }
  })
})
