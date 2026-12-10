#!/usr/bin/env sh
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
python -m pip install -r "$DIR/requirements.txt"
python "$DIR/main.py"
