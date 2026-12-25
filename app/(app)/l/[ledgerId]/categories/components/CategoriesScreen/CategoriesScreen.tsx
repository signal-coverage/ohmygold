"use client";

import { CategoryForm } from "@/components/CategoryForm";
import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Tabs } from "@/components/ui/Tabs";
import type { CategoryType } from "@/server/application/categories/consts";
import { CategoryList } from "./components/CategoryList";
import { RemoveCategoryDialog } from "./components/RemoveCategoryDialog";
import { TYPE_TABS } from "./consts";
import { useCategoriesScreen } from "./hooks";
import { SCREEN } from "./styles";

export function CategoriesScreen() {
  const { categories, readOnlyReason, type, setType, form, removal, removing } = useCategoriesScreen();
  return (
    <div className={SCREEN}>
      <PageHeader
        title="Categorías"
        description="Para ordenar sus movimientos. Cada tipo de movimiento tiene su propia lista."
        actions={
          <Button onPress={() => form.open({ type })} disabledReason={readOnlyReason}>
            Nueva categoría
          </Button>
        }
      />
      <QueryState query={categories} loadingLabel="Cargando categorías" errorTitle="No se pudieron cargar las categorías">
        {(list) => (
          <Tabs
            label="Tipo de movimiento"
            isFitted
            selected={type}
            onChange={(id) => setType(id as CategoryType)}
            items={TYPE_TABS.map((tab) => ({
              id: tab.type,
              label: tab.label,
              content: (
                <CategoryList
                  label={tab.label}
                  categories={list.filter((category) => category.type === tab.type)}
                  readOnlyReason={readOnlyReason}
                  onEdit={(category) => form.open({ type: category.type, category })}
                  onRemove={removal.open}
                />
              ),
            }))}
          />
        )}
      </QueryState>
      <Modal title={form.subject?.category === undefined ? "Nueva categoría" : "Editar categoría"} isOpen={form.subject !== undefined} onClose={form.close}>
        {form.subject !== undefined && <CategoryForm type={form.subject.type} category={form.subject.category} onSaved={form.close} onCancel={form.close} />}
      </Modal>
      <RemoveCategoryDialog category={removing} onClose={removal.close} />
    </div>
  );
}
