#!/bin/bash

echo "Downgrading Database"
./api/alembic.sh downgrade base

echo
echo "Upgrading Database"
./api/alembic.sh upgrade head

echo
echo "Seeding Data"
uv run --directory cli main.py seed
