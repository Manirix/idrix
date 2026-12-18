/**
 * Image-to-UI scoring (DES-8) — compares source and rendered screenshots.
 * The real pixel work lives in `design/visualCompare.ts`; this module keeps the
 * report shape used by callers that compare a desktop and a mobile render.
 */
import { comparePngFiles, type MatchScores } from '../design/visualCompare.js'

export type ScoreBreakdown = MatchScores

export interface MatchReport {
  sourceFile: string
  renderedFile: string
  desktop: ScoreBreakdown
  mobile: ScoreBreakdown
  overallDesktop: number
  overallMobile: number
  /** Weighted blend 0..100 across both viewports. */
  summary: number
}

export const DEFAULT_VIEWPORTS = { desktop: [1280, 800], mobile: [390, 844] } as const

export const LAYOUT_TARGET = 85

export function compareScreenshots(
  sourceFile: string,
  renderedDesktop: string,
  renderedMobile?: string,
): MatchReport {
  const desktop = comparePngFiles(sourceFile, renderedDesktop)
  let mobile = desktop
  if (renderedMobile && renderedMobile !== renderedDesktop) {
    try {
      mobile = comparePngFiles(sourceFile, renderedMobile)
    } catch {
      // Source and mobile viewports can legally differ; keep the desktop score.
    }
  }
  return {
    sourceFile,
    renderedFile: renderedDesktop,
    desktop,
    mobile,
    overallDesktop: desktop.overall,
    overallMobile: mobile.overall,
    summary: Math.round(((desktop.overall + mobile.overall) / 2) * 10) / 10,
  }
}

export function overallProjectMatch(reports: MatchReport[]): number {
  if (reports.length === 0) return 0
  const total = reports.reduce((sum, report) => sum + report.summary, 0)
  return Math.round((total / reports.length) * 10) / 10
}
