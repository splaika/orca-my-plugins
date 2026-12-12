# Office Viewer

Read-only preview of `.pptx`, `.pptm`, `.docx`, `.xlsx` and `.xlsm` files inside Orca.

- Slides are drawn from the file's XML as positioned HTML and SVG. The result is a close preview, not a PowerPoint-exact render.
- Word shows text, tables and images without page layout. Excel shows stored values by sheet, up to 2,000 rows.
- The plugin ships no libraries and has no network access. It never calls `applyEdit`, so it cannot change the file.
- SVG, EMF and WMF image parts are not drawn; linked external images are never fetched.

## Develop

```sh
orca plugin validate .
orca plugin dev watch .
```
