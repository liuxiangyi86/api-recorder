chrome.devtools.panels.create(
    "API Recorder",   // 面板标题
	"icons/icon.png",  // 面板图标（可选）
    "panel.html",      // 面板 HTML 文件
    function(panel) {
        console.log("API Recorder 面板已创建");
    }
);