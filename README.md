# draw.io EMF Export (Shortcut Mode)

This project uses the **shortcut launcher** flow (no draw.io binary patching):
- launcher starts watcher
- launcher starts draw.io with `--enable-plugins`
- watcher stops when draw.io fully exits

## 1) User configuration

Edit this file first:

- `config/user-config.json`

Fields:
- `drawio_exe`: draw.io executable path
- `drawio_args`: launch args (default includes `--enable-plugins`)
- `inkscape_exe`: Inkscape executable path
- `python_exe`: python command/path
- `watch_dir`: queue folder used by plugin + watcher
- `keep_pdf`: keep intermediate PDF or not

Example is already provided in the file.

## 2) Start draw.io (recommended)

Double-click:

- `start_drawio_emf.bat`

Or run:

```powershell
powershell -ExecutionPolicy Bypass -File D:\HUST\transformer\drawio_emf\scripts\start_drawio_with_bridge.ps1
```

## 3) Plugin install

In draw.io:
- `Extras -> Plugins... -> Select File...`
- choose `plugin/export-emf.js`

## 4) Plugin usage

Main export button:
- `File -> Export As -> Export Selected as EMF`

What it does:
- asks where to save `.emf` (path + filename)
- exports selected+cropped PDF
- watcher converts to EMF via Inkscape

Queue folder setting (for different users/machines):
- `Extras -> Configure EMF Queue Folder`
- set it to the same folder as `watch_dir` in `config/user-config.json`

## 5) Optional manual watcher commands

Run watcher only:

```powershell
powershell -ExecutionPolicy Bypass -File D:\HUST\transformer\drawio_emf\scripts\run_watcher.ps1
```

Logs are written to:
- `<watch_dir>\emf_watcher.log`
- `<watch_dir>\emf_watcher.err.log`
