"""Optional Google Cloud Logging integration.

Activated only when both GOOGLE_CLOUD_PROJECT (or GCP_PROJECT) and
GOOGLE_APPLICATION_CREDENTIALS are set and the credentials file exists.
Otherwise this is a safe no-op, so the app runs unchanged without GCP.

Usage: call setup_gcp_logging() once during app startup.
"""
import logging
import os

logger = logging.getLogger(__name__)

_configured = False


def setup_gcp_logging() -> bool:
    """Attach a Google Cloud Logging handler to the app/gunicorn loggers.

    Returns True if Cloud Logging was configured, False otherwise.
    """
    global _configured
    if _configured:
        return True

    project = os.environ.get("GOOGLE_CLOUD_PROJECT") or os.environ.get("GCP_PROJECT")
    creds = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
    if not project or not creds:
        logger.info(
            "Google Cloud Logging disabled "
            "(GOOGLE_CLOUD_PROJECT/GOOGLE_APPLICATION_CREDENTIALS not set)"
        )
        return False
    if not os.path.isfile(creds):
        logger.warning(
            "Google Cloud Logging disabled: credentials file not found: %s", creds
        )
        return False

    try:
        import google.cloud.logging
        from google.cloud.logging.handlers import CloudLoggingHandler

        client = google.cloud.logging.Client(project=project)
        log_name = os.environ.get("GOOGLE_CLOUD_LOG_NAME", "kiselgram-app")
        handler = CloudLoggingHandler(client, name=log_name)

        # Root logger: captures Flask app.logger and most library logs.
        root = logging.getLogger()
        root.addHandler(handler)
        if root.level in (logging.NOTSET, 0) or root.level > logging.INFO:
            root.setLevel(logging.INFO)

        # Gunicorn configures its own loggers with propagate=False, so attach
        # the handler directly to capture access/error logs too.
        for name in ("gunicorn.error", "gunicorn.access", "werkzeug"):
            lg = logging.getLogger(name)
            lg.addHandler(handler)
            if lg.level in (logging.NOTSET, 0) or lg.level > logging.INFO:
                lg.setLevel(logging.INFO)

        _configured = True
        logger.info(
            "Google Cloud Logging enabled: project=%s log=%s", project, log_name
        )
        return True
    except Exception as exc:  # never let logging break the app
        logger.warning("Google Cloud Logging setup failed: %s", exc)
        return False
