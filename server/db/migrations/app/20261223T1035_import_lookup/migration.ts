#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/3b5f0af803236e0b83759621dd2f177601be1839f9c12f9e4716f06318bbf32a/contract';
import endContract from '../../snapshots/3b5f0af803236e0b83759621dd2f177601be1839f9c12f9e4716f06318bbf32a/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/5fe8709817d19f99642fb0b488a2a536775449efc9dbd112d7c192b58185ae28/contract';
import startContract from '../../snapshots/5fe8709817d19f99642fb0b488a2a536775449efc9dbd112d7c192b58185ae28/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createIndex({
        schema: 'public',
        table: 'import_record',
        index: 'import_record_fileHash_idx_c1907263',
        columns: ['fileHash'],
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'import_record',
        policy: {
          naming: { kind: 'wire', prefix: 'member_imports', hash: '513a2d6c' },
          tableName: 'import_record',
          namespaceId: 'public',
          operation: 'select',
          roles: ['ohmygold_app'],
          using: sql`EXISTS (SELECT 1 FROM public.ledger_member m WHERE m."ledgerId" = import_record."resultingLedgerId" AND m."userId" = current_setting('app.user_id', true))`,
          permissive: true,
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
