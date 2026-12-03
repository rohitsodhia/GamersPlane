import os
from typing import Literal


class ConfigStore:
    def __init__(self):
        self.LOGIN_COOKIE = "loginHash"
        self._from_env()
        self.UPLOADS_ROOT = self.IMAGES_HOST_NAME + "/uploads"
        self.AVATARS_ROOT = self.UPLOADS_ROOT + "/avatars"
        self.BACKGROUNDS_ROOT = self.UPLOADS_ROOT + "/backgrounds"
        self.LOGOS_ROOT = self.IMAGES_HOST_NAME + "/logos"

    def _from_env(self):
        self.ENVIRONMENT = os.getenv("ENVIRONMENT", "dev")
        self.TZ = os.getenv("TZ", "UTC")

        self.HOST_NAME = os.getenv("HOST_NAME", "")
        self.V1_HOST_NAME = os.getenv("V1_HOST_NAME", "")
        self.API_HOST_NAME = os.getenv("API_HOST_NAME", "")
        self.IMAGES_HOST_NAME = os.getenv("IMAGES_HOST_NAME", "")
        self.COOKIE_DOMAIN = os.getenv("COOKIE_DOMAIN", "")
        self.ROOT_DIR = os.getenv("ROOT_DIR", "")
        self.IMAGES_DIR = os.getenv("IMAGES_DIR", "")
        self.LOGOS_DIR = self.IMAGES_DIR + "/logos"
        self.UPLOADS_DIR = self.IMAGES_DIR + "/uploads"
        self.AVATARS_DIR = self.UPLOADS_DIR + "/avatars"
        self.BACKGROUNDS_DIR = self.UPLOADS_DIR + "/backgrounds"
        # Reported and staff-removed images; the proxy must never serve this.
        self.QUARANTINE_DIR = self.UPLOADS_DIR + "/quarantine"

        self.JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
        self.JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "")
        self.PVAR = os.getenv("PVAR", "")

        self.EMAIL_HOST = os.getenv("EMAIL_HOST", "localhost")
        self.EMAIL_PORT = int(os.getenv("EMAIL_PORT", 587))
        self.EMAIL_USERNAME = os.getenv("EMAIL_USERNAME") or None
        self.EMAIL_PASSWORD = os.getenv("EMAIL_PASSWORD") or None
        email_start_tls = os.getenv("EMAIL_START_TLS")
        self.EMAIL_START_TLS = (
            True
            if not email_start_tls
            else email_start_tls.strip().lower() in ("1", "true", "yes", "on")
        )
        self.EMAIL_DOMAIN = os.getenv("EMAIL_DOMAIN") or "gamersplane.com"
        email_enabled = os.getenv("EMAIL_ENABLED")
        self.EMAIL_ENABLED = (
            self.ENVIRONMENT != "dev"
            if not email_enabled
            else email_enabled.strip().lower() in ("1", "true", "yes", "on")
        )
        # Bulk mail (e.g. new game emails) to real users; prod only by default
        mass_email_enabled = os.getenv("MASS_EMAIL_ENABLED")
        self.MASS_EMAIL_ENABLED = (
            self.ENVIRONMENT == "prod"
            if not mass_email_enabled
            else mass_email_enabled.strip().lower() in ("1", "true", "yes", "on")
        )

        # Where the Contact Us form delivers
        self.CONTACT_EMAIL = os.getenv("CONTACT_EMAIL", "contact@gamersplane.com")

        self.TURNSTILE_SECRET_KEY = os.getenv("TURNSTILE_SECRET_KEY", "")

        self.PAGINATE_PER_PAGE = int(os.getenv("PAGINATE_PER_PAGE", 20))

        dialect = os.getenv("DATABASE_DIALECT", "postgresql")
        self.DATABASE_DIALECT: Literal["postgresql", "mysql"] = self._get_dialect(
            dialect
        )
        self.DATABASE_HOST = os.getenv("DATABASE_HOST", "postgres")
        self.DATABASE_PORT = int(os.getenv("DATABASE_PORT", 5432))
        self.DATABASE_USER = os.getenv("DATABASE_USER", "gamersplane")
        self.DATABASE_PASSWORD = os.getenv("DATABASE_PASSWORD", "test123")
        self.DATABASE_DATABASE = os.getenv("DATABASE_DATABASE", "gamersplane")
        self.DATABASE_SSH_USERNAME = os.getenv("DATABASE_SSH_USERNAME", None)
        self.DATABASE_SSH_PKEY = "/ssh_key"

        legacy_dialect = os.getenv("LEGACY_DATABASE_DIALECT", "mysql")
        self.LEGACY_DATABASE_DIALECT: Literal["postgresql", "mysql"] = (
            self._get_dialect(legacy_dialect)
        )
        self.LEGACY_DATABASE_HOST = os.getenv("LEGACY_DATABASE_HOST", "mysql")
        self.LEGACY_DATABASE_PORT = int(os.getenv("LEGACY_DATABASE_PORT", 3306))
        self.LEGACY_DATABASE_USER = os.getenv("LEGACY_DATABASE_USER", "gamersplane")
        self.LEGACY_DATABASE_PASSWORD = os.getenv("LEGACY_DATABASE_PASSWORD", "test123")
        self.LEGACY_DATABASE_DATABASE = os.getenv(
            "LEGACY_DATABASE_DATABASE", "gamersplane"
        )
        self.LEGACY_DATABASE_SSH_USERNAME = os.getenv(
            "LEGACY_DATABASE_SSH_USERNAME", None
        )
        self.LEGACY_DATABASE_SSH_PKEY = "/legacy_ssh_key"

    def _get_dialect(self, dialect: str) -> Literal["postgresql"] | Literal["mysql"]:
        if dialect == "postgresql":
            return "postgresql"
        elif dialect == "mysql":
            return "mysql"
        else:
            raise ValueError("DATABASE_DIALECT must be either 'postgresql' or 'mysql'")


configs = ConfigStore()
