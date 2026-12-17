import type { AnnotationType, CapturedAnnotation } from '@/services/comments'

/**
 * Converts annotations between the API's format and the Syncfusion PDF Viewer's. Depends on the viewer's
 * internal import format: re-check when upgrading @syncfusion packages.
 */

/** The viewer types its annotations as `any`; their shape depends on the kind and on how they were made. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ViewerObject = any

/** An annotation as drawn in the viewer, where only its author can move or change it. */
export type DrawnAnnotation = CapturedAnnotation & { can_edit: boolean }

const MARKUP_TYPES: Record<string, AnnotationType> = {
  Highlight: 'highlight',
  Underline: 'underline',
  Strikethrough: 'strikethrough',
}

/** The API's limit for the marked text. */
const MAX_TEXT_LENGTH = 10_000

/** New annotations have `left`, `top`…; text marks drawn by `importAnnotation()` come back as `Left`, `Top`… */
function readBounds(b: ViewerObject) {
  return {
    x: b.left ?? b.Left ?? b.x ?? b.X,
    y: b.top ?? b.Top ?? b.y ?? b.Y,
    width: b.width ?? b.Width,
    height: b.height ?? b.Height,
  }
}

/** Reads an item of the viewer's `annotationCollection`; null for kinds the app does not save. */
export function captureAnnotation(item: ViewerObject): CapturedAnnotation | null {
  if (item.shapeAnnotationType === 'textMarkup') {
    const type = MARKUP_TYPES[item.textMarkupAnnotationType]
    if (!type) return null
    return {
      viewer_id: item.annotationId,
      type,
      page_index: item.pageNumber,
      bounds: [...item.bounds]
        .map(readBounds)
        // The viewer adds empty rectangles for the spaces between words at some zoom levels.
        .filter((b) => b.width > 0 && b.height > 0),
      text: (item.textMarkupContent ?? '').slice(0, MAX_TEXT_LENGTH),
      style: { color: item.color, opacity: item.opacity, rotation: item.annotationRotation ?? 0 },
    }
  }
  if (item.shapeAnnotationType === 'FreeText') {
    return {
      viewer_id: item.annotationId,
      type: 'text_box',
      page_index: item.pageNumber,
      bounds: [readBounds(item.bounds)],
      text: (item.dynamicText ?? '').slice(0, MAX_TEXT_LENGTH),
      style: {
        opacity: item.opacity,
        font_size: item.fontSize,
        font_family: item.fontFamily,
        font_color: item.fontColor,
        fill_color: item.fillColor,
        border_color: item.strokeColor,
        border_width: item.thickness,
        text_align: item.textAlign,
      },
    }
  }
  return null
}

/**
 * The object the viewer's `importAnnotation()` draws in the browser, without a request to the PDF server.
 *
 * Not for its `addAnnotation()`, which gives text boxes a border, unlocks them, and turns their text
 * sideways on rotated pages.
 *
 * @param pageRotation A page's own rotation in degrees (0, 90, 180 or 270).
 */
export function toViewerImport(
  annotations: DrawnAnnotation[],
  pageRotation: (pageIndex: number) => number,
): { pdfAnnotation: Record<number, ViewerObject> } {
  const pdfAnnotation: Record<number, ViewerObject> = {}

  for (const annotation of annotations) {
    // Every list must be there: the viewer reads some without checking.
    const page = (pdfAnnotation[annotation.page_index] ??= {
      textMarkupAnnotation: [],
      shapeAnnotation: [],
      redactionAnnotation: [],
      measureShapeAnnotation: [],
      stampAnnotations: [],
      stickyNotesAnnotation: [],
      freeTextAnnotation: [],
      signatureAnnotation: [],
      signatureInkAnnotation: [],
      linkAnnotation: [],
      // Without it only one kind per page is registered: marks on a page with a text box would ignore clicks.
      annotationOrder: [],
    })
    const { style, type } = annotation
    const bounds = annotation.bounds.map((b) => ({
      X: b.x,
      Y: b.y,
      Left: b.x,
      Top: b.y,
      Width: b.width,
      Height: b.height,
      Right: b.x + b.width,
      Bottom: b.y + b.height,
    }))
    const common = {
      AnnotName: annotation.viewer_id,
      Opacity: style.opacity ?? 1,
      Comments: [],
      State: 'Unmarked',
      StateModel: 'None',
      IsPrint: true,
      IsLocked: !annotation.can_edit,
      // A locked annotation ignores clicks unless selecting it is allowed, and cannot be taken off the page,
      // even by the app, unless deleting it is: useFileComments puts back what the user may not delete.
      ...(annotation.can_edit ? {} : { AllowedInteractions: ['Select', 'Delete'] }),
    }

    if (type === 'text_box') {
      const rotation = pageRotation(annotation.page_index)
      const item = {
        ...common,
        AnnotType: 'freeText',
        Name: annotation.viewer_id,
        Subject: 'Text Box',
        MarkupText: annotation.text,
        Text: annotation.text,
        Bounds: bounds[0],
        // Without a list, the viewer fails on every mouse move over the text box.
        CalloutLines: [],
        // The viewer turns the text by the page's rotation minus this: when equal, it stays upright.
        Rotate: rotation,
        PageRotation: rotation,
        Thickness: style.border_width ?? 0,
        StrokeColor: style.border_color,
        FillColor: style.fill_color,
        FontColor: style.font_color,
        FontSize: style.font_size,
        FontFamily: style.font_family,
        TextAlign: style.text_align,
        Font: { Bold: false, Italic: false, Strikeout: false, Underline: false },
      }
      page.freeTextAnnotation.push(item)
      page.annotationOrder.push(item)
    } else {
      const name = Object.keys(MARKUP_TYPES).find((key) => MARKUP_TYPES[key] === type)
      const item = {
        ...common,
        AnnotType: 'textMarkup',
        TextMarkupAnnotationType: name,
        Subject: name,
        Color: style.color,
        Bounds: bounds,
        Rect: {
          left: Math.min(...bounds.map((b) => b.Left)),
          top: Math.min(...bounds.map((b) => b.Top)),
          right: Math.max(...bounds.map((b) => b.Right)),
          bottom: Math.max(...bounds.map((b) => b.Bottom)),
        },
        TextMarkupContent: annotation.text,
        AnnotationRotation: style.rotation ?? 0,
      }
      page.textMarkupAnnotation.push(item)
      page.annotationOrder.push(item)
    }
  }

  return { pdfAnnotation }
}
