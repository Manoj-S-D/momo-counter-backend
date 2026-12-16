export default {
  table: 'sales_c',
  rules: {
    read: 'authenticated',
    create: 'authenticated',
    update: 'authenticated',
    delete: 'authenticated',
  },
};
