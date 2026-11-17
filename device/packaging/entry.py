"""PyInstaller entry point for the Cadence device service."""
import sys

from cadence_device.service import main

if __name__ == "__main__":
    sys.exit(main())
