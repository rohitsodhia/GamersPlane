from sqlalchemy import text


async def test_committed_changes_stay_inside_test_transaction(db_session):
    await db_session.execute(text("CREATE TEMP TABLE test_transaction_isolation (id int)"))
    await db_session.execute(text("INSERT INTO test_transaction_isolation VALUES (1)"))
    await db_session.commit()
    await db_session.execute(text("INSERT INTO test_transaction_isolation VALUES (2)"))
    await db_session.rollback()
    assert await db_session.scalar(text("SELECT count(*) FROM test_transaction_isolation")) == 1


async def test_previous_test_commit_was_rolled_back(db_session):
    assert await db_session.scalar(
        text("SELECT to_regclass('pg_temp.test_transaction_isolation')")
    ) is None
