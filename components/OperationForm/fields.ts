import type { ComponentType } from "react";
import { AdjustmentFields } from "./components/AdjustmentFields";
import { ConversionFields } from "./components/ConversionFields";
import { ExpenseFields } from "./components/ExpenseFields";
import { IncomeFields } from "./components/IncomeFields";
import { OpeningBalanceFields } from "./components/OpeningBalanceFields";
import { TransferFields } from "./components/TransferFields";
import type { OperationFieldsProps, OperationType } from "./types";

/** The fields of each type. Apart from `consts.ts`, which those components import. */
export const FIELDS: Readonly<Record<OperationType, ComponentType<OperationFieldsProps>>> = {
  INCOME: IncomeFields,
  EXPENSE: ExpenseFields,
  TRANSFER: TransferFields,
  CONVERSION: ConversionFields,
  OPENING_BALANCE: OpeningBalanceFields,
  ADJUSTMENT: AdjustmentFields,
};
