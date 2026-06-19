import mongoose, { Schema } from "mongoose";

const categorySchema = new Schema({
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },

}, { timestamps: true })

//auto generate slug
categorySchema.pre("validate", function () {
    if (this.name) {
        this.name = this.name.trim();
        this.slug = this.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    }
})

export const Category = mongoose.model("Category", categorySchema);