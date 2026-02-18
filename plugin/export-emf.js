/**
 * One-click EMF export bridge for draw.io Desktop.
 * This plugin enqueues export jobs to a local spool folder.
 * A local watcher process performs PDF -> EMF conversion via Inkscape.
 */
Draw.loadPlugin(function(ui)
{
	if (!EditorUi.isElectronApp || typeof electron === 'undefined')
	{
		return;
	}

	var graph = ui.editor.graph;
	var lastOutDirKey = 'emfBridge.lastOutputDir';
	var queueDirKey = 'emfBridge.queueDir';
	var defaultQueueDir = 'D:/HUST/transformer/drawio_emf/out';

	mxResources.parse('exportSelectedAsEmfBridge=Export Selected as EMF');
	mxResources.parse('configureEmfQueueFolder=Configure EMF Queue Folder');
	mxResources.parse('emfBridgeNeedsSelection=Please select at least one shape before exporting.');
	mxResources.parse('emfBridgeQueueDirMissing=EMF bridge queue folder is missing. Please start draw.io with bridge launcher first.');
	mxResources.parse('emfBridgeWatcherMissing=EMF watcher is not running. Start draw.io using start_drawio_emf.bat. Continue queueing anyway?');
	mxResources.parse('emfBridgeQueued=EMF export job queued.\nOutput: ');
	mxResources.parse('emfBridgeExportFailed=EMF export enqueue failed.');

	function req(msg)
	{
		if (typeof msg === 'string')
		{
			msg = {action: msg};
		}

		return new Promise(function(resolve, reject)
		{
			electron.request(msg, resolve, function(errMsg, errObj)
			{
				if (errObj != null)
				{
					reject(errObj);
				}
				else
				{
					reject(new Error(errMsg || 'Request failed'));
				}
			});
		});
	}

	function showError(message)
	{
		ui.handleError({message: message || mxResources.get('unknownError')});
	}

	function joinPath(dir, file)
	{
		if (dir == null || dir.length == 0)
		{
			return file;
		}

		return (/[\\\/]$/.test(dir)) ? (dir + file) : (dir + '/' + file);
	}

	function makeJobId()
	{
		var d = new Date();
		var p = function(v) { return (v < 10) ? ('0' + v) : ('' + v); };
		var ts = d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' +
			p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
		return ts + '-' + Math.floor(Math.random() * 1000000);
	}

	function getQueueDir()
	{
		return localStorage.getItem(queueDirKey) || defaultQueueDir;
	}

	async function pickQueueDir()
	{
		var cur = getQueueDir();
		var paths = await req({
			action: 'showOpenDialog',
			defaultPath: cur,
			properties: ['openDirectory', 'createDirectory']
		});

		if (paths != null && paths[0] != null)
		{
			localStorage.setItem(queueDirKey, paths[0]);
			return paths[0];
		}

		return null;
	}

	async function isWatcherAlive(queueDir)
	{
		try
		{
			var heartbeatFile = joinPath(queueDir, '.emf_watcher.heartbeat.json');
			var check = await req({action: 'checkFileExists', pathParts: [heartbeatFile]});

			if (check == null || check.exists !== true)
			{
				return false;
			}

			var stat = await req({action: 'fileStat', file: heartbeatFile});

			if (stat == null)
			{
				return false;
			}

			var now = Date.now();
			var mtimeMs = null;

			if (stat.mtimeMs != null)
			{
				mtimeMs = stat.mtimeMs;
			}
			else if (stat.mtime != null)
			{
				mtimeMs = new Date(stat.mtime).getTime();
			}

			if (mtimeMs == null || !isFinite(mtimeMs))
			{
				return false;
			}

			return (now - mtimeMs) < 15000;
		}
		catch (e)
		{
			return false;
		}
	}

	function requestPdfBase64(ignoreSelection, crop)
	{
		return new Promise(function(resolve, reject)
		{
			var reqObj = ui.createDownloadRequest('', 'pdf', ignoreSelection, '1', false,
				true, 1, 0, false, false, null, null, null, crop,
				null, null, null, null, null);

			reqObj.send(function()
			{
				resolve(reqObj.getText());
			}, reject);
		});
	}

	async function pickOutputPath()
	{
		var docs = await req('getDocumentsFolder');
		if (docs == null || typeof docs !== 'string')
		{
			docs = '.';
		}

		var outDir = localStorage.getItem(lastOutDirKey) || docs;
		var outputPath = await req({
			action: 'showSaveDialog',
			defaultPath: joinPath(outDir, ui.getBaseFilename(true) + '.emf'),
			filters: [{name: 'EMF Images', extensions: ['emf']}]
		});

		if (outputPath != null)
		{
			var savedDir = await req({action: 'dirname', path: outputPath});
			if (savedDir != null && typeof savedDir === 'string')
			{
				localStorage.setItem(lastOutDirKey, savedDir);
			}
		}

		return outputPath;
	}

	async function enqueueEmfExport()
	{
		if (graph.isSelectionEmpty())
		{
			mxUtils.alert(mxResources.get('emfBridgeNeedsSelection'));
			return;
		}

		var queueDir = getQueueDir();

		if (!ui.spinner.spin(document.body, mxResources.get('export')))
		{
			return;
		}

		try
		{
			var queueExists = await req({action: 'checkFileExists', pathParts: [queueDir]});
			if (queueExists == null || queueExists.exists !== true)
			{
				var chosen = await pickQueueDir();
				if (chosen == null)
				{
					throw new Error(mxResources.get('emfBridgeQueueDirMissing') + '\n' + queueDir);
				}
				queueDir = chosen;
			}

			var watcherAlive = await isWatcherAlive(queueDir);
			if (!watcherAlive)
			{
				if (!confirm(mxResources.get('emfBridgeWatcherMissing')))
				{
					return;
				}
			}

			var outputPath = await pickOutputPath();
			if (outputPath == null)
			{
				return;
			}

			var pdfBase64 = await requestPdfBase64(false, true);
			var jobId = makeJobId();
			var inputPdf = joinPath(queueDir, jobId + '.toemf.pdf');
			var jobFile = joinPath(queueDir, jobId + '.toemf.job.json');

			await req({
				action: 'writeFile',
				path: inputPdf,
				data: pdfBase64,
				enc: 'base64'
			});

			var job = JSON.stringify({
				input_pdf: inputPdf,
				output_emf: outputPath,
				created_at: new Date().toISOString()
			});

			await req({
				action: 'writeFile',
				path: jobFile,
				data: job,
				enc: 'utf-8'
			});

			mxUtils.alert(mxResources.get('emfBridgeQueued') + outputPath);
		}
		catch (e)
		{
			showError(mxResources.get('emfBridgeExportFailed') + '\n\n' +
				((e != null && e.message != null) ? e.message : e));
		}
		finally
		{
			ui.spinner.stop();
		}
	}

	ui.actions.addAction('exportSelectedAsEmfBridge...', function()
	{
		enqueueEmfExport();
	});

	ui.actions.addAction('configureEmfQueueFolder...', function()
	{
		pickQueueDir().catch(function(e)
		{
			showError((e != null && e.message != null) ? e.message : e);
		});
	});

	function hookMenus()
	{
		try
		{
			var exportMenu = ui.menus.get('exportAs');
			if (exportMenu != null && !exportMenu.emfBridgeHooked)
			{
				var oldExportMenuFunct = exportMenu.funct;
				exportMenu.funct = function(menu, parent)
				{
					oldExportMenuFunct.apply(this, arguments);
					ui.menus.addMenuItems(menu, ['-', 'exportSelectedAsEmfBridge'], parent);
				};
				exportMenu.emfBridgeHooked = true;
			}
		}
		catch (e)
		{
			// ignore
		}

		try
		{
			ui.menus.addMenuItems(['exportSelectedAsEmfBridge', 'configureEmfQueueFolder'], 'extras');
		}
		catch (e)
		{
			// ignore
		}
	}

	hookMenus();
	window.setTimeout(hookMenus, 300);
});
