import logging
import threading
import uvicorn
from .app import create_app
from .ops import create_ops

logging.basicConfig(level=logging.INFO, format="%(message)s")
threading.Thread(target=uvicorn.run, kwargs={"app":create_ops(), "host":"127.0.0.1", "port":9001,
                 "access_log":False, "proxy_headers":False, "log_config":None, "log_level":"warning"}, daemon=True).start()
uvicorn.run(create_app(), host="0.0.0.0", port=8443, access_log=False, proxy_headers=False, log_config=None, log_level="warning", limit_concurrency=64, timeout_graceful_shutdown=15)
