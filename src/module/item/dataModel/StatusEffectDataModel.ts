import { DataModelSchemaType, fields, SplittermondDataModel } from "../../data/SplittermondDataModel";
import { damageClassification, getDescriptorFields, validatedBoolean } from "./commonFields";
import { ItemFeaturesModel } from "./propertyModels/ItemFeaturesModel";
import { isConditionDamage } from "module/util/damage/conditionDamage";
import SplittermondItem from "../item";
import { from14_2_6_migrateCombatEvent, from14_3_1_normalizeStatusEffectLevel, migrateModifiers } from "./migrations";

function StatusEffectDataModelSchema() {
    return {
        ...getDescriptorFields(),
        modifier: new fields.StringField({ required: true, nullable: true }),
        level: new fields.NumberField({ required: true, nullable: false, initial: 1 }),
        // Health levels require the affected actor and cannot be validated as a standalone weapon roll.
        damage: new fields.SchemaField(
            {
                stringInput: new fields.StringField({
                    required: true,
                    nullable: false,
                    initial: "",
                    trim: true,
                    validate: isConditionDamage,
                }),
            },
            { required: true, nullable: false }
        ),
        ...damageClassification(),
        damagePerLevel: validatedBoolean(),
        features: new fields.EmbeddedDataField(ItemFeaturesModel, { required: true, nullable: false }),
        combatEvent: new fields.SchemaField(
            {
                startTick: new fields.NumberField({ required: true, nullable: true, initial: null }),
                worldTimeStart: new fields.NumberField({ required: true, nullable: true, initial: null }),
                interval: new fields.NumberField({
                    required: true,
                    nullable: true,
                    initial: null,
                    validate: (x) => x > 0 || x == null,
                }),
                repeats: new fields.NumberField({ required: true, nullable: true, initial: null }),
                macroRef: new fields.SchemaField(
                    {
                        name: new fields.StringField({ required: true, nullable: true, initial: null }),
                        uuid: new fields.StringField({ required: true, nullable: true, initial: null }),
                    },
                    { required: true, nullable: false }
                ),
                postDescription: new fields.BooleanField({ required: true, nullable: false, initial: true }),
            },
            { required: true, nullable: false }
        ),
    };
}

export type StatusEffectDataModelType = DataModelSchemaType<typeof StatusEffectDataModelSchema>;

export class StatusEffectDataModel extends SplittermondDataModel<StatusEffectDataModelType, SplittermondItem> {
    static defineSchema = StatusEffectDataModelSchema;

    static migrateData(source: unknown) {
        source = migrateModifiers(source);
        source = from14_2_6_migrateCombatEvent(source);
        source = from14_3_1_normalizeStatusEffectLevel(source);
        return super.migrateData(source);
    }
}
